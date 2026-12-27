import { act, useEffect } from 'react'

import { ChatListItem, useChatList } from '../ChatList'

const { create } = require('react-test-renderer')

type ChangeListener = (event: { databaseFilePath: string; tableName: string }) => void
const mockGetAllAsync = jest.fn()
const mockListeners = new Set<ChangeListener>()

jest.mock('@db', () => ({
    sqliteDB: {
        databasePath: '/db.db',
        getAllAsync: (...args: unknown[]) => mockGetAllAsync(...args),
    },
}))
jest.mock('expo-sqlite', () => ({
    addDatabaseChangeListener: (listener: ChangeListener) => {
        mockListeners.add(listener)
        return { remove: () => mockListeners.delete(listener) }
    },
}))

const row = (id: number, entryCount = 0): ChatListItem => ({
    id: id,
    name: `Chat ${id}`,
    user_id: null,
    last_modified: id,
    entryCount: entryCount,
})

const deferred = () => {
    let resolve!: (rows: ChatListItem[]) => void
    const promise = new Promise<ChatListItem[]>((done) => {
        resolve = done
    })
    return { promise: promise, resolve: resolve }
}

const changed = (tableName: string, databaseFilePath = '/db.db') => {
    mockListeners.forEach((listener) =>
        listener({ tableName: tableName, databaseFilePath: databaseFilePath })
    )
}

let result: ReturnType<typeof useChatList>
let root: ReturnType<typeof create>
const Probe = ({ characterId }: { characterId: number }) => {
    const current = useChatList(characterId)
    useEffect(() => {
        result = current
    }, [current])
    return null
}

beforeEach(() => {
    jest.useFakeTimers()
    mockGetAllAsync.mockReset()
})

afterEach(async () => {
    await act(async () => root?.unmount())
    expect(mockListeners.size).toBe(0)
    jest.useRealTimers()
})

test('loads metadata asynchronously, reuses cached rows on remount, and refreshes changes', async () => {
    mockGetAllAsync.mockResolvedValue([row(1)])
    await act(async () => {
        root = create(<Probe characterId={101} />)
    })
    expect(mockGetAllAsync).toHaveBeenCalledWith(expect.any(String), [101])
    expect(result.data).toEqual([row(1)])
    expect(result.loading).toBe(false)

    // The drawer opening again does not remount the hook or query the database.
    await act(async () => root.update(<Probe characterId={101} />))
    expect(mockGetAllAsync).toHaveBeenCalledTimes(1)

    mockGetAllAsync.mockResolvedValue([row(2, 3), row(1)])
    await act(async () => {
        changed('chat_entries')
        changed('chat_entries')
        changed('chats')
        jest.runOnlyPendingTimers()
    })
    expect(mockGetAllAsync).toHaveBeenCalledTimes(2)
    expect(result.data).toEqual([row(2, 3), row(1)])

    await act(async () => root.unmount())
    const refresh = deferred()
    mockGetAllAsync.mockReturnValue(refresh.promise)
    await act(async () => {
        root = create(<Probe characterId={101} />)
    })
    expect(result.data).toEqual([row(2, 3), row(1)])
    expect(result.loading).toBe(true)
    await act(async () => refresh.resolve([row(1)]))
    expect(result.data).toEqual([row(1)])

    await act(async () => {
        changed('chat_swipes')
        changed('chats', '/other.db')
        jest.runOnlyPendingTimers()
    })
    expect(mockGetAllAsync).toHaveBeenCalledTimes(3)
})

test('does not publish a stale read after a mutation or a character switch', async () => {
    const first = deferred()
    const second = deferred()
    mockGetAllAsync.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise)
    await act(async () => {
        root = create(<Probe characterId={102} />)
    })
    await act(async () => {
        changed('chat_entries')
        first.resolve([row(3)])
    })
    expect(result.data).toEqual([])
    expect(mockGetAllAsync).toHaveBeenCalledTimes(2)

    mockGetAllAsync.mockResolvedValue([row(4)])
    await act(async () => root.update(<Probe characterId={103} />))
    expect(result.data).toEqual([row(4)])
    await act(async () => second.resolve([row(3, 1)]))
    expect(result.data).toEqual([row(4)])
})

test('keeps cached rows on query failure and allows retry', async () => {
    mockGetAllAsync.mockResolvedValue([row(5)])
    await act(async () => {
        root = create(<Probe characterId={104} />)
    })
    mockGetAllAsync.mockRejectedValue(new Error('read failed'))
    await act(async () => {
        changed('chats')
        jest.runOnlyPendingTimers()
    })
    expect(result.data).toEqual([row(5)])
    expect(result.error).toContain('read failed')
    expect(result.loading).toBe(false)

    mockGetAllAsync.mockResolvedValue([])
    await act(async () => result.retry())
    expect(result.error).toBeUndefined()
    expect(result.data).toEqual([])
})
