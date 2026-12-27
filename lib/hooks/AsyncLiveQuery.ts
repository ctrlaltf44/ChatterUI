import { addDatabaseChangeListener } from 'expo-sqlite'
import { useEffect, useRef, useState } from 'react'

import { sqliteDB } from '@db'

// Last result per key, so remounting a screen shows data immediately while it refreshes.
const cache = new Map<string, unknown>()

type Snapshot<T> = {
    key: string
    data: T
    updatedAt?: number
    error?: unknown
}

/**
 * Async replacement for drizzle's Expo `useLiveQuery`, which runs synchronously on the JS thread.
 * Reruns `query` when any of `tables` change. `key` must change whenever the query inputs change.
 */
export const useAsyncLiveQuery = <T>(
    key: string,
    query: () => Promise<T>,
    tables: readonly string[],
    initial: T,
    // Keep showing the previous key's result until the new one loads, e.g. paging or filtering.
    keepPrevious = false
) => {
    const queryRef = useRef(query)
    const initialRef = useRef(initial)
    const [snapshot, setSnapshot] = useState<Snapshot<T>>()
    const tableKey = tables.join(',')

    // Runs before the read effect below, so a key change reads with the new query.
    useEffect(() => {
        queryRef.current = query
        initialRef.current = initial
    })

    useEffect(() => {
        let disposed = false
        let running = false
        let dirty = false
        let timer: ReturnType<typeof setTimeout> | undefined
        const watched = tableKey.split(',')

        const refresh = async () => {
            timer = undefined
            running = true
            do {
                dirty = false
                try {
                    const data = await queryRef.current()
                    if (!disposed && !dirty) {
                        cache.set(key, data)
                        setSnapshot({ key: key, data: data, updatedAt: Date.now() })
                    }
                } catch (error) {
                    if (!disposed && !dirty) {
                        setSnapshot({
                            key: key,
                            data: (cache.has(key) ? cache.get(key) : initialRef.current) as T,
                            updatedAt: Date.now(),
                            error: error,
                        })
                    }
                }
                // A change during the read needs another read, not a stale write.
            } while (dirty && !disposed)
            running = false
        }

        const listener = addDatabaseChangeListener(({ databaseFilePath, tableName }) => {
            if (databaseFilePath !== sqliteDB.databasePath) return
            if (!watched.includes(tableName)) return
            dirty = true
            // Batch row notifications into one refresh per event-loop turn.
            if (!running && timer === undefined) timer = setTimeout(refresh, 0)
        })
        void refresh()

        return () => {
            disposed = true
            listener.remove()
            if (timer !== undefined) clearTimeout(timer)
        }
    }, [key, tableKey])

    const current = snapshot?.key === key || keepPrevious ? snapshot : undefined
    return {
        data:
            snapshot?.key !== key && cache.has(key)
                ? (cache.get(key) as T)
                : current
                  ? current.data
                  : initial,
        updatedAt: current?.updatedAt,
        error: current?.error,
    }
}
