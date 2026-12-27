#!/usr/bin/env python3
"""Build a synthetic ChatterUI database for perf testing.

Applies every migration in journal order and marks them as applied, so the app
imports it without migrating. Data is random but deterministic per --seed.

    python3 tools/make_perf_db.py --out /tmp/0.9.10-perf.db
"""

import argparse
import json
import random
import sqlite3
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MIGRATIONS = ROOT / 'db' / 'migrations'

WORDS = (
    'moon cell server lantern harbor ember glass river quiet storm violet signal archive '
    'orchard copper winter garden static velvet canyon mirror thread compass hollow '
    'ivory lattice nebula paper rust salt shadow tide umbra vessel willow zenith'
).split()
FIRST = 'Aria Bram Cyra Dorian Elin Fenn Galen Hana Iris Juno Kael Lyra Mira Niko Orin Pia Quill Rhea Soren Tavi'.split()
LAST = 'Ashford Blackwood Crane Dusk Ember Frost Grey Hale Ives Kestrel Lowe Marsh North Vale Wren'.split()
TAGS = 'fantasy scifi romance horror comedy mystery slice-of-life adventure drama assistant villain mentor rival noir cyberpunk historical'.split()


def text(rng, lo, hi):
    return ' '.join(rng.choice(WORDS) for _ in range(rng.randint(lo, hi)))


def apply_migrations(con):
    journal = json.loads((MIGRATIONS / 'meta' / '_journal.json').read_text())
    for entry in journal['entries']:
        sql = (MIGRATIONS / f"{entry['tag']}.sql").read_text()
        for statement in sql.split('--> statement-breakpoint'):
            if statement.strip():
                con.executescript(statement)
    con.execute(
        'CREATE TABLE IF NOT EXISTS "__drizzle_migrations" '
        '(id INTEGER PRIMARY KEY AUTOINCREMENT, hash text NOT NULL, created_at numeric)'
    )
    con.executemany(
        'INSERT INTO "__drizzle_migrations" (hash, created_at) VALUES (?, ?)',
        [('', e['when']) for e in journal['entries']],
    )


def fill(con, rng, args):
    now = int(time.time() * 1000)
    con.executemany('INSERT INTO tags (id, tag) VALUES (?, ?)', list(enumerate(TAGS, 1)))

    def card(cid, kind):
        name = f'{rng.choice(FIRST)} {rng.choice(LAST)}'
        return (
            cid, kind, name, name if kind == 'user' else '', text(rng, 200, 600), text(rng, 40, 120),
            text(rng, 60, 200), text(rng, 10, 40), text(rng, 30, 80), text(rng, 30, 80),
            now - rng.randint(0, 10**10), f'creator{rng.randint(1, 40)}', int(rng.random() < 0.1),
            now - rng.randint(0, 10**10),
        )

    cards = [card(i, 'user') for i in range(1, args.users + 1)]
    cards += [card(i, 'character') for i in range(args.users + 1, args.users + args.characters + 1)]
    con.executemany(
        'INSERT INTO characters (id, type, name, profile_name, description, first_mes, mes_example, '
        'creator_notes, scenario, personality, image_id, creator, favorite, last_modified) '
        'VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
        cards,
    )
    char_ids = [c[0] for c in cards if c[1] == 'character']
    user_ids = [c[0] for c in cards if c[1] == 'user']

    con.executemany(
        'INSERT INTO character_tags (character_id, tag_id) VALUES (?, ?)',
        [(cid, t) for cid in char_ids for t in rng.sample(range(1, len(TAGS) + 1), rng.randint(0, 4))],
    )
    con.executemany(
        'INSERT INTO character_greetings (character_id, greeting) VALUES (?, ?)',
        [(cid, text(rng, 40, 150)) for cid in char_ids for _ in range(rng.randint(0, 3))],
    )

    for lid in range(1, args.lorebooks + 1):
        con.execute(
            'INSERT INTO lorebooks (id, name, description, scan_depth, token_budget) VALUES (?,?,?,?,?)',
            (lid, f'Lorebook {lid} {rng.choice(WORDS)}', text(rng, 5, 30), rng.randint(1, 10), 2048),
        )
        con.executemany(
            'INSERT INTO lorebook_entries (lorebook_id, keys, content, name, secondary_keys) VALUES (?,?,?,?,?)',
            [
                (lid, json.dumps(rng.sample(WORDS, 3)), text(rng, 40, 200), f'Entry {e}', '[]')
                for e in range(rng.randint(args.entries // 2, args.entries))
            ],
        )
    con.executemany(
        'INSERT OR IGNORE INTO character_lorebooks (character_id, lorebook_id) VALUES (?, ?)',
        [(rng.choice(char_ids), rng.randint(1, args.lorebooks)) for _ in range(args.lorebooks * 3)],
    )

    chat_id = 0
    entry_id = 0
    big_chat = None
    for cid in char_ids:
        for _ in range(rng.randint(1, args.chats)):
            chat_id += 1
            # One chat per character is long; the first long chat is printed for testing.
            long_chat = _ == 0 and rng.random() < 0.25
            msgs = args.long_messages if long_chat else rng.randint(2, args.messages)
            if long_chat and big_chat is None:
                big_chat = chat_id
            created = now - rng.randint(0, 10**10)
            con.execute(
                'INSERT INTO chats (id, create_date, character_id, user_id, last_modified, name) VALUES (?,?,?,?,?,?)',
                (chat_id, created // 1000, cid, rng.choice(user_ids), created, f'Chat {text(rng, 1, 3)}'),
            )
            entries, swipes, attachments = [], [], []
            for order in range(msgs):
                entry_id += 1
                is_user = order % 2 == 1
                n_swipes = 1 if is_user else rng.choices([1, 2, 3, 5], [70, 15, 10, 5])[0]
                entries.append((entry_id, chat_id, int(is_user), 'User' if is_user else 'Char', order, n_swipes - 1))
                t = created // 1000 + order * 30
                for _s in range(n_swipes):
                    timings = None if is_user else json.dumps({'predicted_n': rng.randint(50, 400)})
                    swipes.append((entry_id, text(rng, 15, 90), t, t, t + 5, timings))
                if rng.random() < 0.01:
                    attachments.append((entry_id, f'file:///perf/{entry_id}.png', 'image', 'image/png', f'{entry_id}.png', 1024))
            con.executemany('INSERT INTO chat_entries (id, chat_id, is_user, name, "order", swipe_id) VALUES (?,?,?,?,?,?)', entries)
            con.executemany(
                'INSERT INTO chat_swipes (entry_id, swipe, send_date, gen_started, gen_finished, timings) VALUES (?,?,?,?,?,?)',
                swipes,
            )
            con.executemany(
                'INSERT INTO chat_attachment (chat_entry_id, uri, type, mime_type, name, size) VALUES (?,?,?,?,?,?)',
                attachments,
            )
    return big_chat


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--out', default='/tmp/0.9.10-perf.db')
    p.add_argument('--seed', type=int, default=1)
    p.add_argument('--users', type=int, default=5)
    p.add_argument('--characters', type=int, default=800)
    p.add_argument('--chats', type=int, default=8, help='max chats per character')
    p.add_argument('--messages', type=int, default=40, help='max messages per normal chat')
    p.add_argument('--long-messages', type=int, default=1200, help='messages in long chats')
    p.add_argument('--lorebooks', type=int, default=60)
    p.add_argument('--entries', type=int, default=120, help='max entries per lorebook')
    args = p.parse_args()

    out = Path(args.out)
    out.unlink(missing_ok=True)
    con = sqlite3.connect(out)
    con.execute('PRAGMA journal_mode=DELETE')
    apply_migrations(con)
    with con:
        big_chat = fill(con, random.Random(args.seed), args)
    con.execute('VACUUM')
    assert con.execute('PRAGMA integrity_check').fetchone()[0] == 'ok'
    counts = {t: con.execute(f'SELECT count(*) FROM "{t}"').fetchone()[0] for t in
              ('characters', 'chats', 'chat_entries', 'chat_swipes', 'lorebooks', 'lorebook_entries')}
    con.close()
    print(json.dumps({'out': str(out), 'size_mb': round(out.stat().st_size / 1e6, 1), 'long_chat_id': big_chat, **counts}))


if __name__ == '__main__':
    main()
