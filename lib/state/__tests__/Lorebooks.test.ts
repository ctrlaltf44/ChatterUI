const mockDatabase = {
    query: {
        characterLorebooks: { findMany: jest.fn() },
        chatLorebooks: { findMany: jest.fn() },
        lorebooks: { findMany: jest.fn() },
    },
    transaction: jest.fn(),
}

jest.mock('@db', () => ({ db: mockDatabase }))
jest.mock(
    'db/schema',
    () => ({
        characterLorebooks: {},
        chatLorebooks: {},
        lorebookEntries: {},
        lorebooks: {},
    }),
    { virtual: true }
)
jest.mock('@lib/storage/MMKV', () => ({
    createMMKVStorage: () => ({
        getItem: jest.fn(() => null),
        setItem: jest.fn(),
        removeItem: jest.fn(),
    }),
}))
jest.mock('@lib/state/Logger', () => ({
    Logger: {
        errorToast: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
    },
}))

// Module mocks must be installed before this stateful module is loaded.
// eslint-disable-next-line import/first
import { Lorebooks } from '../Lorebooks'

const entry = (overrides: Record<string, unknown> = {}) => ({
    bookId: 1,
    entryId: 1,
    bookName: 'Book',
    keys: [],
    secondaryKeys: [],
    content: '123456',
    constant: true,
    selective: false,
    selectiveLogic: 0,
    scanDepth: null,
    tokenBudget: null,
    recursiveScanning: false,
    insertionOrder: 100,
    position: 0,
    priority: 100,
    caseSensitive: null,
    matchWholeWords: null,
    ...overrides,
})

const build = (tokenizer: (text: string) => number | Promise<number> = (text) => text.length) =>
    Lorebooks.buildCharacterLorebookPrompt({
        characterId: 1,
        messages: [] as never[],
        tokenizer: tokenizer,
        maxLength: 200,
    })

describe('Lorebooks prompt selection', () => {
    beforeEach(() => {
        jest.restoreAllMocks()
        Lorebooks.useSettingsStore.setState({
            scanDepth: 2,
            minActivations: 0,
            minActivationsDepthMax: 0,
            contextBudgetPercent: 25,
            budgetCap: 0,
            includeNames: true,
            recursiveScanning: false,
            caseSensitive: false,
            matchWholeWords: false,
            maxRecursionSteps: 0,
        })
        jest.spyOn(Lorebooks.db.query, 'chatEntries').mockResolvedValue([])
        jest.spyOn(Lorebooks.db.query, 'globalEntries').mockResolvedValue([])
    })

    test('enforces one global budget, including wrappers, and independent per-book budgets', async () => {
        Lorebooks.useSettingsStore.setState({ budgetCap: 43 })
        jest.spyOn(Lorebooks.db.query, 'characterEntries').mockResolvedValue([
            entry({ bookId: 1, entryId: 1, content: '123456', tokenBudget: 10 }),
            entry({ bookId: 1, entryId: 2, content: 'abcdef', tokenBudget: 10 }),
            entry({ bookId: 2, entryId: 3, content: 'ABCDEF', tokenBudget: 10 }),
            entry({ bookId: 3, entryId: 4, content: 'uvwxyz', tokenBudget: null }),
            entry({ bookId: 4, entryId: 5, content: 'ignored!', tokenBudget: null }),
        ] as never)

        const result = await build()

        expect(result.rawText).toBe('123456\nABCDEF\nuvwxyz')
        expect(result.count).toBe(3)
        expect(result.length).toBe(42)
    })

    test('honors recursive scanning enabled by a book and bounds recursion steps', async () => {
        Lorebooks.useSettingsStore.setState({ maxRecursionSteps: 1 })
        jest.spyOn(Lorebooks.db.query, 'characterEntries').mockResolvedValue([
            entry({ bookId: 1, entryId: 1, content: 'opens-door' }),
            entry({
                bookId: 1,
                entryId: 2,
                constant: false,
                keys: ['opens-door'],
                content: 'finds-key',
                recursiveScanning: true,
            }),
            entry({
                bookId: 1,
                entryId: 3,
                constant: false,
                keys: ['finds-key'],
                content: 'too-deep',
                recursiveScanning: true,
            }),
        ] as never)

        const result = await build()

        expect(result.rawText).toBe('opens-door\nfinds-key')
    })

    test('includes global lorebooks once even when also linked', async () => {
        const shared = entry({ bookId: 9, entryId: 1, content: 'global-lore' })
        jest.spyOn(Lorebooks.db.query, 'characterEntries').mockResolvedValue([shared] as never)
        jest.spyOn(Lorebooks.db.query, 'globalEntries').mockResolvedValue([
            shared,
            entry({ bookId: 10, entryId: 2, content: 'world-rules' }),
        ] as never)

        const result = await build()

        expect(result.rawText).toBe('global-lore\nworld-rules')
    })

    test('keeps before/after text and caches token counts for duplicate content', async () => {
        const tokenizer = jest.fn((text: string) => text.length)
        jest.spyOn(Lorebooks.db.query, 'characterEntries').mockResolvedValue([
            entry({ bookId: 1, entryId: 1, content: 'same', position: 0 }),
            entry({ bookId: 2, entryId: 2, content: 'same', position: 1 }),
        ] as never)

        const result = await build(tokenizer)

        expect(result.beforeText).toBe('same')
        expect(result.afterText).toBe('same')
        expect(result.rawText).toBe('same\nsame')
        expect(tokenizer.mock.calls.filter(([text]) => text === 'same')).toHaveLength(1)
    })
})
