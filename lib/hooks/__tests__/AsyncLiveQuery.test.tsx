import { act, useEffect } from 'react'

import { useAsyncLiveQuery } from '../AsyncLiveQuery'

const { create } = require('react-test-renderer')

type ChangeListener = (event: { databaseFilePath: string; tableName: string }) => void
const mockListeners = new Set<ChangeListener>()

jest.mock('@db', () => ({ sqliteDB: { databasePath: '/db.db' } }))
jest.mock('expo-sqlite', () => ({
    addDatabaseChangeListener: (listener: ChangeListener) => {
        mockListeners.add(listener)
        return { remove: () => mockListeners.delete(listener) }
    },
}))

const changed = (tableName: string, databaseFilePath = '/db.db') =>
    mockListeners.forEach((listener) =>
        listener({ tableName: tableName, databaseFilePath: databaseFilePath })
    )

const deferred = () => {
    let resolve!: (value: string) => void
    const promise = new Promise<string>((done) => {
        resolve = done
    })
    return { promise: promise, resolve: resolve }
}

let result: { data: string; updatedAt?: number }
const Probe = (props: { name: string; query: () => Promise<string>; keepPrevious?: boolean }) => {
    const current = useAsyncLiveQuery(
        props.name,
        props.query,
        ['items'],
        'initial',
        props.keepPrevious
    )
    useEffect(() => {
        result = current
    }, [current])
    return null
}

const flush = () =>
    act(async () => {
        jest.runOnlyPendingTimers()
        await Promise.resolve()
    })

beforeEach(() => jest.useFakeTimers())
afterEach(() => mockListeners.clear())

it('rereads on watched table changes only and drops stale reads', async () => {
    const reads = [deferred(), deferred(), deferred()]
    let call = 0
    const query = jest.fn(() => reads[call++].promise)
    let root: ReturnType<typeof create>
    await act(async () => {
        root = create(<Probe name="test:stale" query={query} />)
    })
    expect(result.data).toBe('initial')

    changed('other')
    changed('items', '/other.db')
    await flush()
    expect(query).toHaveBeenCalledTimes(1)

    // A change while the first read is in flight discards that read.
    changed('items')
    await act(async () => reads[0].resolve('stale'))
    expect(result.data).toBe('initial')
    await act(async () => reads[1].resolve('fresh'))
    expect(result.data).toBe('fresh')
    expect(query).toHaveBeenCalledTimes(2)

    changed('items')
    changed('items')
    await flush()
    expect(query).toHaveBeenCalledTimes(3)
    await act(async () => reads[2].resolve('again'))
    expect(result.data).toBe('again')
    await act(async () => root.unmount())
})

it('keeps the previous key result while the next key loads', async () => {
    const next = deferred()
    let root: ReturnType<typeof create>
    await act(async () => {
        root = create(<Probe name="test:page1" query={async () => 'page1'} keepPrevious />)
    })
    expect(result.data).toBe('page1')

    await act(async () => {
        root.update(<Probe name="test:page2" query={() => next.promise} keepPrevious />)
    })
    expect(result.data).toBe('page1')
    await act(async () => next.resolve('page2'))
    expect(result.data).toBe('page2')
    await act(async () => root.unmount())
})
