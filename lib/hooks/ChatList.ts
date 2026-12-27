import { addDatabaseChangeListener } from 'expo-sqlite'
import { useCallback, useEffect, useState } from 'react'

import { sqliteDB } from '@db'

export type ChatListItem = {
    id: number
    name: string
    user_id: number | null
    last_modified: number | null
    entryCount: number
}

// Only metadata is cached. Message text and swipes are loaded when a chat is selected.
const cache = new Map<number, ChatListItem[]>()
const emptyList: ChatListItem[] = []

export const queryChatList = (characterId: number) =>
    sqliteDB.getAllAsync<ChatListItem>(
        `SELECT c.id, c.name, c.user_id, c.last_modified,
            (SELECT count(*) FROM chat_entries e WHERE e.chat_id = c.id) AS entryCount
         FROM chats c
         WHERE c.character_id = ?
         ORDER BY c.last_modified DESC, c.id DESC`,
        [characterId]
    )

type ChatListSnapshot = {
    characterId: number
    data: ChatListItem[]
    loading: boolean
    error?: string
}

// Keep this mounted outside the drawer so opening it never starts a synchronous query.
export const useChatList = (characterId?: number) => {
    const [snapshot, setSnapshot] = useState<ChatListSnapshot>()
    const [retryCount, setRetryCount] = useState(0)
    const retry = useCallback(() => setRetryCount((value) => value + 1), [])

    useEffect(() => {
        if (characterId === undefined) return
        let disposed = false
        let running = false
        let dirty = false
        let timer: ReturnType<typeof setTimeout> | undefined

        setSnapshot({
            characterId: characterId,
            data: cache.get(characterId) ?? emptyList,
            loading: true,
        })

        const refresh = async () => {
            timer = undefined
            running = true
            do {
                dirty = false
                try {
                    // Drizzle's Expo adapter executes synchronously even when awaited.
                    const data = await queryChatList(characterId)
                    if (!disposed && !dirty) {
                        cache.set(characterId, data)
                        setSnapshot({ characterId: characterId, data: data, loading: false })
                    }
                } catch (error) {
                    if (!disposed && !dirty) {
                        setSnapshot({
                            characterId: characterId,
                            data: cache.get(characterId) ?? emptyList,
                            loading: false,
                            error: String(error),
                        })
                    }
                }
                // A mutation during the read needs another read, not a stale cache write.
            } while (dirty && !disposed)
            running = false
        }

        const listener = addDatabaseChangeListener(({ databaseFilePath, tableName }) => {
            if (databaseFilePath !== sqliteDB.databasePath) return
            if (!['chats', 'chat_entries', 'characters'].includes(tableName)) return
            dirty = true
            // Batch row notifications from imports/deletes into one refresh per event-loop turn.
            if (!running && timer === undefined) timer = setTimeout(refresh, 0)
        })
        void refresh()

        return () => {
            disposed = true
            listener.remove()
            if (timer !== undefined) clearTimeout(timer)
        }
    }, [characterId, retryCount])

    const current = snapshot?.characterId === characterId ? snapshot : undefined
    return {
        data:
            current?.data ??
            (characterId === undefined ? emptyList : cache.get(characterId)) ??
            emptyList,
        loading: characterId !== undefined && (current?.loading ?? true),
        error: current?.error,
        retry: retry,
    }
}
