import journal from '../../../db/migrations/meta/_journal.json'
import { checkDatabaseCompatibility } from '../compatibility'

const reader = (rows: { created_at: number }[] | Error) => ({
    getAllAsync: async <T>() => {
        if (rows instanceof Error) throw rows
        return rows as T[]
    },
})

const when = (idx: number) => journal.entries[idx].when

describe('checkDatabaseCompatibility', () => {
    test('accepts pre-fork and current databases', async () => {
        const preFork = Array.from({ length: 18 }, (_, i) => ({ created_at: when(i) }))
        expect((await checkDatabaseCompatibility(reader(preFork))).ok).toBe(true)
        const current = journal.entries.map((entry) => ({ created_at: entry.when }))
        expect((await checkDatabaseCompatibility(reader(current))).ok).toBe(true)
    })

    test('rejects databases with migrations we do not know', async () => {
        // upstream 0018_nice_loki
        const upstream = [{ created_at: when(17) }, { created_at: 1777208521850 }]
        const result = await checkDatabaseCompatibility(reader(upstream))
        expect(result.ok).toBe(false)
    })

    test('rejects files without migration history', async () => {
        const result = await checkDatabaseCompatibility(reader(new Error('no such table')))
        expect(result.ok).toBe(false)
    })
})
