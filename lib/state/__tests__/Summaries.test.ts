jest.mock('@db', () => ({ db: {}, readDb: {} }))
jest.mock('db/schema', () => ({ chats: {}, chatSummaries: {} }), { virtual: true })
jest.mock('@lib/storage/MMKV', () => ({
    createMMKVStorage: () => ({ getItem: () => null, setItem: () => {}, removeItem: () => {} }),
}))

// eslint-disable-next-line import/first
import { applySummaries, isSummaryStale, selectNextRange, sourceKey } from '../Summaries'

const msg = (id: number, isUser: boolean, swipeId = id * 10) =>
    ({ id: id, is_user: isUser, swipe_id: 0, swipes: [{ id: swipeId, swipe: `m${id}` }] }) as never

// user/assistant alternating, ids 1..8
const chat = [1, 2, 3, 4, 5, 6, 7, 8].map((id) => msg(id, id % 2 === 1))

const summary = (overrides: Record<string, unknown>) =>
    ({
        id: 1,
        chat_id: 1,
        content: 'S',
        start_entry_id: 1,
        end_entry_id: 4,
        source_key: '',
        enabled: true,
        created_at: 1,
        ...overrides,
    }) as never

describe('summaries', () => {
    test('next range keeps the latest exchange and ends on an assistant reply', () => {
        const range = selectNextRange(chat, [], 100)
        // second-latest assistant reply is id 6
        expect(range.map((m: { id: number }) => m.id)).toEqual([1, 2, 3, 4, 5, 6])
        const capped = selectNextRange(chat, [], 50)
        expect(capped.map((m: { id: number }) => m.id)).toEqual([1, 2, 3, 4])
        const after = selectNextRange(chat, [summary({ end_entry_id: 4 })], 100)
        expect(after.map((m: { id: number }) => m.id)).toEqual([5, 6])
    })

    test('replaces covered messages and prefers the newest overlapping summary', () => {
        const result = applySummaries(chat, [
            summary({ id: 1, content: 'old', start_entry_id: 1, end_entry_id: 4, created_at: 1 }),
            summary({ id: 2, content: 'new', start_entry_id: 1, end_entry_id: 6, created_at: 2 }),
            summary({ id: 3, content: 'off', start_entry_id: 7, end_entry_id: 8, enabled: false }),
        ])
        expect(result.summaryText).toBe('new')
        expect(result.messages.map((m: { id: number }) => m.id)).toEqual([7, 8])
    })

    test('detects edited or reswiped sources', () => {
        const covered = chat.slice(0, 4)
        const s = summary({ source_key: sourceKey(covered) })
        expect(isSummaryStale(s, chat)).toBe(false)
        const reswiped = [msg(1, true), msg(2, false, 999), ...chat.slice(2)]
        expect(isSummaryStale(s, reswiped)).toBe(true)
    })
})
