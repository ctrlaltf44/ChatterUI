import { and, asc, eq } from 'drizzle-orm'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { db as database, readDb } from '@db'
import { Storage } from '@lib/enums/Storage'
import { createMMKVStorage } from '@lib/storage/MMKV'
import { chats, chatSummaries, ChatSummaryType } from 'db/schema'

import type { ChatEntry } from './Chat'

export type ChatSummary = ChatSummaryType

export const defaultSummaryPrompt =
    'Summarize this conversation as factual memory for continuing it. Preserve important events, decisions, relationships, names, unresolved questions, and relevant details. Do not invent information. Return only the summary.'

export type SummarySettings = {
    prompt: string
    // Fraction of the context the prompt must reach before the reminder shows.
    noticeThreshold: number
    // Summarize at most this share of history, so newer dialogue stays verbatim.
    maxCoverage: number
    maxOutputTokens: number
    warnOnSourceChanges: boolean
}

export const defaultSummarySettings: SummarySettings = {
    prompt: defaultSummaryPrompt,
    noticeThreshold: 80,
    maxCoverage: 50,
    maxOutputTokens: 1024,
    warnOnSourceChanges: true,
}

export const sourceKey = (messages: ChatEntry[]) =>
    messages
        .map((message) => `${message.id}:${message.swipes[message.swipe_id]?.id ?? -1}`)
        .join(',')

/** A summary is stale when its covered messages were edited, reswiped or deleted. */
export const isSummaryStale = (summary: ChatSummary, messages: ChatEntry[]) => {
    const covered = messages.filter(
        (message) => message.id >= summary.start_entry_id && message.id <= summary.end_entry_id
    )
    return sourceKey(covered) !== summary.source_key
}

/**
 * Newest eligible end is the second-latest assistant reply, so the latest exchange
 * always stays verbatim. Returns the slice of `messages` to summarize next.
 */
export const selectNextRange = (
    messages: ChatEntry[],
    summaries: ChatSummary[],
    maxCoverage: number
) => {
    const assistantIndexes = messages.flatMap((message, index) => (message.is_user ? [] : [index]))
    const cutoff = assistantIndexes.at(-2)
    if (cutoff === undefined) return []
    const lastCovered = Math.max(-1, ...summaries.map((summary) => summary.end_entry_id))
    const start = messages.findIndex((message) => message.id > lastCovered)
    if (start === -1 || start > cutoff) return []
    const limit = Math.max(1, Math.floor((messages.length * maxCoverage) / 100))
    let end = Math.min(cutoff, start + limit - 1)
    // End on an assistant reply so a summary never splits an exchange.
    while (end > start && messages[end].is_user) end--
    return messages.slice(start, end + 1)
}

/**
 * Replaces covered messages with their summaries. Overlapping summaries resolve to the
 * newest one. Returns the visible messages and the summary text, oldest first.
 */
export const applySummaries = (messages: ChatEntry[], summaries: ChatSummary[]) => {
    const active = summaries
        .filter((summary) => summary.enabled && summary.content.trim())
        .sort((a, b) => b.created_at - a.created_at)
    const used: ChatSummary[] = []
    for (const summary of active) {
        const overlaps = used.some(
            (other) =>
                summary.start_entry_id <= other.end_entry_id &&
                other.start_entry_id <= summary.end_entry_id
        )
        if (!overlaps) used.push(summary)
    }
    if (used.length === 0) return { messages: messages, summaryText: '', count: 0 }
    used.sort((a, b) => a.start_entry_id - b.start_entry_id)
    const covered = (id: number) =>
        used.some((summary) => id >= summary.start_entry_id && id <= summary.end_entry_id)
    return {
        messages: messages.filter((message) => !covered(message.id)),
        summaryText: used.map((summary) => summary.content.trim()).join('\n\n'),
        count: used.length,
    }
}

// Last prompt size per chat, so the chat screen can show the reminder.
export const useContextUsage = create<{
    usage: Record<number, { used: number; capacity: number }>
    record: (chatId: number, used: number, capacity: number) => void
}>()((set) => ({
    usage: {},
    record: (chatId, used, capacity) =>
        set((state) => ({ usage: { ...state.usage, [chatId]: { used, capacity } } })),
}))

export const recordContextUsage = (chatId: number | undefined, used: number, capacity: number) => {
    if (chatId && capacity > 0) useContextUsage.getState().record(chatId, used, capacity)
}

export namespace Summaries {
    export const useSettingsStore = create<
        SummarySettings & { update: (changes: Partial<SummarySettings>) => void }
    >()(
        persist(
            (set) => ({
                ...defaultSummarySettings,
                update: (changes) => set(changes),
            }),
            { name: Storage.SummarySettings, storage: createMMKVStorage(), version: 1 }
        )
    )

    export namespace db {
        export namespace query {
            export const list = (chatId: number) =>
                readDb.query.chatSummaries.findMany({
                    where: eq(chatSummaries.chat_id, chatId),
                    orderBy: [asc(chatSummaries.start_entry_id)],
                })

            export const chatFlags = async (chatId: number) => {
                const chat = await readDb.query.chats.findFirst({
                    where: eq(chats.id, chatId),
                    columns: { use_summaries: true, summary_notice_dismissed: true },
                })
                return chat ?? { use_summaries: true, summary_notice_dismissed: false }
            }
        }

        export namespace mutate {
            export const create = async (params: {
                chatId: number
                content: string
                messages: ChatEntry[]
            }) => {
                const [{ id }] = await database
                    .insert(chatSummaries)
                    .values({
                        chat_id: params.chatId,
                        content: params.content,
                        start_entry_id: params.messages[0].id,
                        end_entry_id: params.messages[params.messages.length - 1].id,
                        source_key: sourceKey(params.messages),
                    })
                    .returning({ id: chatSummaries.id })
                return id
            }

            export const update = async (
                id: number,
                params: Partial<Pick<ChatSummary, 'content' | 'enabled' | 'source_key'>>
            ) => {
                await database.update(chatSummaries).set(params).where(eq(chatSummaries.id, id))
            }

            export const remove = async (chatId: number, id: number) => {
                await database
                    .delete(chatSummaries)
                    .where(and(eq(chatSummaries.chat_id, chatId), eq(chatSummaries.id, id)))
            }

            export const setChatFlags = async (
                chatId: number,
                flags: Partial<{ use_summaries: boolean; summary_notice_dismissed: boolean }>
            ) => {
                await database.update(chats).set(flags).where(eq(chats.id, chatId))
            }
        }
    }
}
