// Times old vs new read queries against a synthetic DB (tools/make_perf_db.py).
//   npx tsx tools/bench_queries.ts /tmp/0.9.10-perf.db

import { asc, count, desc, eq, getTableColumns, sql } from 'drizzle-orm'
import { drizzle } from 'drizzle-orm/sqlite-proxy'
import { DatabaseSync } from 'node:sqlite'

import * as schema from '../db/schema'

const { chats, chatEntries, lorebooks, lorebookEntries } = schema

const file = process.argv[2] ?? '/tmp/0.9.10-perf.db'
const sqlite = new DatabaseSync(file, { readOnly: true } as never)
const db = drizzle(
    async (query, params, method) => {
        const stmt = sqlite.prepare(query)
        ;(stmt as unknown as { setReturnArrays(v: boolean): void }).setReturnArrays(true)
        if (method === 'get') return { rows: stmt.get(...(params as any[])) as any }
        return { rows: stmt.all(...(params as any[])) as any[] }
    },
    { schema }
)

const time = async (label: string, fn: () => Promise<unknown>, runs = 5) => {
    await fn()
    const samples: number[] = []
    let size = 0
    for (let i = 0; i < runs; i++) {
        const start = performance.now()
        const result = await fn()
        samples.push(performance.now() - start)
        size = JSON.stringify(result).length
    }
    samples.sort((a, b) => a - b)
    const median = samples[Math.floor(runs / 2)]
    console.log(
        `${label.padEnd(44)} ${median.toFixed(1).padStart(8)} ms  ${(size / 1e6).toFixed(2)} MB`
    )
    return median
}

const busiest = sqlite
    .prepare('SELECT character_id FROM chats GROUP BY character_id ORDER BY count(*) DESC LIMIT 1')
    .get() as { character_id: number }
const longChat = sqlite
    .prepare('SELECT chat_id FROM chat_entries GROUP BY chat_id ORDER BY count(*) DESC LIMIT 1')
    .get() as { chat_id: number }

const main = async () => {
    console.log(`db ${file}, character ${busiest.character_id}, long chat ${longChat.chat_id}\n`)

    const oldChats = await time('chat list: old (join + group by)', () =>
        db
            .select({ ...getTableColumns(chats), entryCount: count(chatEntries.id) })
            .from(chats)
            .leftJoin(chatEntries, eq(chats.id, chatEntries.chat_id))
            .groupBy(chats.id)
            .where(eq(chats.character_id, busiest.character_id))
            .orderBy(desc(chats.last_modified))
    )
    const newChats = await time('chat list: new (indexed subquery)', async () =>
        sqlite
            .prepare(
                `SELECT c.id, c.name, c.user_id, c.last_modified,
                    (SELECT count(*) FROM chat_entries e WHERE e.chat_id = c.id) AS entryCount
                 FROM chats c WHERE c.character_id = ?
                 ORDER BY c.last_modified DESC, c.id DESC`
            )
            .all(busiest.character_id)
    )

    const oldLore = await time('lorebook list: old (all entries)', () =>
        db.query.lorebooks.findMany({
            orderBy: [asc(lorebooks.name)],
            with: { entries: true, lorebooks: { with: { character: true } }, chatLorebooks: true },
        })
    )
    const newLore = await time('lorebook list: new (counts only)', () =>
        db.query.lorebooks.findMany({
            orderBy: [asc(lorebooks.name)],
            extras: {
                entryCount:
                    sql<number>`(select count(*) from lorebook_entries lorebook_entry where lorebook_entry.lorebook_id = "lorebooks"."id")`.as(
                        'entry_count'
                    ),
            },
            with: {
                lorebooks: {
                    columns: { character_id: true },
                    with: { character: { columns: { id: true, name: true } } },
                },
            },
        })
    )
    await time('lorebook entries: one book on demand', () =>
        db.query.lorebookEntries.findMany({
            where: eq(lorebookEntries.lorebook_id, 1),
            orderBy: [asc(lorebookEntries.id)],
        })
    )

    await time('full chat load (all messages + swipes)', () =>
        db.query.chats.findFirst({
            where: eq(chats.id, longChat.chat_id),
            with: {
                messages: {
                    orderBy: chatEntries.order,
                    with: { swipes: true, attachments: true },
                },
            },
        })
    )

    console.log(
        `\nchat list ${(oldChats / newChats).toFixed(1)}x faster, lorebook list ${(oldLore / newLore).toFixed(1)}x faster`
    )
    console.log(
        'On device the old queries ran synchronously on the JS thread; the new ones run on a background thread.'
    )
}

main()
