import { and, count, desc, eq, getTableColumns, inArray, like, sql } from 'drizzle-orm'
import { randomUUID } from 'expo-crypto'
import * as Notifications from 'expo-notifications'
import mime from 'mime/lite'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'

import { db as database, readDb } from '@db'
import { Tokenizer } from '@lib/engine/Tokenizer'
import { applyRegexScripts } from '@lib/hooks/TextFilter'
import { replaceMacros } from '@lib/state/Macros'
import { MacroVariables, setMacroVariableScope } from '@lib/state/MacroVariables'
import { AppDirectory, copyFile, deleteFile, fileInfo } from '@lib/utils/File'
import { convertToFormatInstruct } from '@lib/utils/TextFormat'
import {
    chatAttachments,
    ChatAttachmentType,
    chatEntries,
    ChatEntryType,
    chatLorebooks,
    chats,
    ChatSwipe,
    chatSwipes,
    ChatType,
    characters,
    CompletionTimings,
} from 'db/schema'

import { Characters } from './Characters'
import { Logger } from './Logger'
import { AppSettings } from '../constants/GlobalValues'
import { mmkv } from '../storage/MMKV'

export interface ChatSwipeState extends ChatSwipe {
    token_count?: number
    attachment_count?: number
    regen_cache?: string
}

export interface ChatEntry extends ChatEntryType {
    swipes: ChatSwipeState[]
    attachments: ChatAttachmentType[]
}

export interface ChatData extends ChatType {
    messages: ChatEntry[]
    autoScroll?: { cause: 'search' | 'saveScroll'; index: number }
}

interface ChatSearchQueryResult {
    swipeId: number
    chatId: number
    chatEntryId: number
    chatName: string
    swipe: string
    sendDate: number
}

interface ChatSearchResult extends Omit<ChatSearchQueryResult, 'sendDate'> {
    sendDate: Date
}

export interface ChatState {
    data: ChatData | undefined
    buffer: OutputBuffer
    // chat data
    load: (
        chatId: number,
        overrideScrollOffset?: { value: number; type: 'entryId' | 'index' }
    ) => Promise<void>
    delete: (chatId: number) => Promise<void>
    reset: () => void

    // chat entry data
    addEntry: (
        name: string,
        is_user: boolean,
        message: string,
        attachments?: string[]
    ) => Promise<number | void>
    updateEntry: (
        index: number,
        message: string,
        options?: {
            updateFinished?: boolean
            updateStarted?: boolean
            verifySwipeId?: number
            timings?: CompletionTimings
            resetTimings?: boolean
        }
    ) => Promise<void>
    deleteEntry: (index: number) => Promise<void>
    deleteEntries: (indices: number[]) => Promise<void>
    renameChat: (chatId: number, name: string) => void
    applyCurrentPersona: (userId: number, userName: string) => Promise<boolean>
    // swipe data
    swipe: (index: number, direction: number, options?: { wrap?: boolean }) => Promise<boolean>
    addSwipe: (index: number, message?: string) => Promise<number | void>

    // buffer data
    setBuffer: (data: OutputBuffer) => void
    insertBuffer: (data: string) => void
    updateFromBuffer: (cachedSwipeId?: number) => Promise<void>
    insertLastToBuffer: () => void

    // regen data
    setRegenCache: () => void
    getRegenCache: () => string
    resetRegenCache: () => void

    // attachments
    // add attachment
    removeAttachment: (entryId: number, attachmentId: number) => Promise<void>

    // generation system
    getTokenCount: (
        index: number,
        options?: { addAttachments: boolean; lastImageOnly: boolean }
    ) => Promise<number>
    stopGenerating: () => void
    startGenerating: (swipeId: number) => void
}

type InferenceStateType = {
    abortFunction: () => void | Promise<void>
    nowGenerating: boolean
    currentSwipeId?: number
    startGenerating: (swipeId: number) => void
    stopGenerating: () => void
    setAbort: (fn: () => void | Promise<void>) => void
}

type OutputBuffer = {
    data: string
    timings?: CompletionTimings
    error?: string
}

type ChatSwipeUpdated = Pick<ChatSwipe, 'swipe' | 'id'> & Partial<Omit<ChatSwipe, 'swipe' | 'id'>>
// TODO: Functionalize and move elsewhere
export const sendGenerateCompleteNotification = async () => {
    const showMessage = mmkv.getBoolean(AppSettings.ShowNotificationText)

    const notificationTitle = showMessage
        ? (Characters.useCharacterStore.getState().card?.name ?? '')
        : 'Response Complete'

    const notificationText = showMessage
        ? Chats.useChatState.getState().buffer?.data?.trim()
        : 'ChatterUI has finished a response.'

    Notifications.scheduleNotificationAsync({
        content: {
            title: notificationTitle,
            body: notificationText,
            sound: mmkv.getBoolean(AppSettings.PlayNotificationSound),
            vibrate: mmkv.getBoolean(AppSettings.VibrateNotification) ? [250, 125, 250] : undefined,
            badge: 0,
            data: {
                chatId: Chats.useChatState.getState().data?.id,
                characterId: Characters.useCharacterStore.getState().id,
            },
        },
        trigger: null,
    })
    Notifications.setBadgeCountAsync(0)
}

export const useInference = create<InferenceStateType>((set, get) => ({
    abortFunction: () => {
        get().stopGenerating()
    },
    nowGenerating: false,
    currentSwipeId: undefined,
    startGenerating: (swipeId: number) => set({ currentSwipeId: swipeId, nowGenerating: true }),
    stopGenerating: () => {
        set({
            nowGenerating: false,
            currentSwipeId: undefined,
            abortFunction: () => get().stopGenerating(),
        })
        if (mmkv.getBoolean(AppSettings.NotifyOnComplete)) sendGenerateCompleteNotification()
    },
    setAbort: (fn) => {
        set({
            abortFunction: async () => {
                await fn()
            },
        })
    },
}))

// Non-reactive token-count cache. Storing counts in zustand state caused a
// full ChatWindow re-render per uncached message during prompt building.
type SwipeTokenCacheEntry = {
    text: string
    attachmentCount: number
    count: number
}
const swipeTokenCache = new Map<number, SwipeTokenCacheEntry>()
const SWIPE_TOKEN_CACHE_LIMIT = 4096

export namespace Chats {
    let latestLoadRequest = 0

    export const useChatState = create<ChatState>((set, get: () => ChatState) => ({
        data: undefined,
        buffer: { data: '' },
        startGenerating: (swipeId: number) => {
            useInference.getState().startGenerating(swipeId)
        },
        // TODO : Replace this function
        stopGenerating: async () => {
            const cachedSwipeId = useInference.getState().currentSwipeId
            Logger.info(`Saving Chat`)
            await get().updateFromBuffer(cachedSwipeId)
            useInference.getState().stopGenerating()
            get().setBuffer({ data: '' })
        },
        load: async (chatId, overrideScrollOffset) => {
            const loadRequest = ++latestLoadRequest
            const data = (await db.query.chat(chatId)) as ChatData | undefined
            if (loadRequest !== latestLoadRequest) return
            setMacroVariableScope(data?.id)

            if (data?.user_id && mmkv.getBoolean(AppSettings.AutoLoadUser)) {
                const userID = Characters.useUserStore.getState().id
                if (userID !== data.user_id) {
                    Logger.info('Autoloading User with ID: ' + data.user_id)
                    const name = await Characters.useUserStore.getState().setCard(data.user_id)
                    if (name) {
                        Logger.infoToast('Loading User : ' + name)
                    } else {
                        Logger.warn(
                            `Failed to load User with ID ${data.user_id}, it was likely deleted. Consider relinking this chat.`
                        )
                    }
                }
            }

            if (data) {
                if (overrideScrollOffset !== undefined) {
                    if (overrideScrollOffset.type === 'index') {
                        const entryIndex = Math.max(
                            0,
                            data.messages.length - overrideScrollOffset.value
                        )
                        data.autoScroll = { cause: 'search', index: entryIndex }
                    }
                    if (overrideScrollOffset.type === 'entryId') {
                        const entryIndex = data.messages.findIndex(
                            (item) => item.id === overrideScrollOffset.value
                        )
                        if (entryIndex !== -1) {
                            data.autoScroll = {
                                cause: 'search',
                                index: data.messages.length - entryIndex - 1,
                            }
                        }
                    }
                } else {
                    // we assume this is taken from ChatWindow
                    data.autoScroll = { cause: 'saveScroll', index: data.scroll_offset }
                }

                if (data.autoScroll?.index && data.autoScroll.index > data.messages.length) {
                    data.autoScroll.index = data.messages.length - 1
                }
            }

            if (loadRequest !== latestLoadRequest) return
            set({
                data: data,
            })
        },

        delete: async (chatId: number) => {
            await db.mutate.deleteChat(chatId)
            MacroVariables.clearChat(chatId)
            if (get().data?.id === chatId) get().reset()
        },

        reset: () => {
            latestLoadRequest++
            setMacroVariableScope(undefined)
            set({ data: undefined })
        },

        addEntry: async (
            name: string,
            is_user: boolean,
            message: string,
            attachments: string[] = []
        ) => {
            const data = get().data
            if (!data) return
            const chatId = data.id
            const order =
                data.messages.length > 0 ? data.messages[data.messages.length - 1].order + 1 : 0
            const entry = await db.mutate.createEntry(
                chatId,
                name,
                is_user,
                order,
                message,
                attachments
            )
            if (entry) {
                set((state) => {
                    if (!state.data || state.data.id !== chatId) return state
                    if (state.data.messages.some((message) => message.id === entry.id)) return state
                    return {
                        data: {
                            ...state.data,
                            messages: [...state.data.messages, entry],
                        },
                    }
                })
            }
            return entry?.swipes[0].id
        },
        deleteEntry: async (index: number) => {
            const data = get().data
            const entryId = data?.messages[index]?.id
            if (!data || !entryId) return

            await db.mutate.deleteChatEntry(entryId)

            set((state) => {
                if (!state.data || state.data.id !== data.id) return state
                return {
                    data: {
                        ...state.data,
                        messages: state.data.messages.filter((item) => item.id !== entryId),
                    },
                }
            })
        },
        deleteEntries: async (indices: number[]) => {
            const data = get().data
            if (!data || indices.length === 0) return
            const indexSet = new Set(indices)
            const entryIds = data.messages
                .filter((_, index) => indexSet.has(index))
                .map((message) => message.id)
                .filter(Boolean)
            if (entryIds.length === 0) return

            await db.mutate.deleteChatEntries(entryIds)

            // Filter the latest state by stable IDs so concurrent additions/updates are preserved.
            const idSet = new Set(entryIds)
            set((state) => {
                if (!state.data || state.data.id !== data.id) return state
                return {
                    data: {
                        ...state.data,
                        messages: state.data.messages.filter((message) => !idSet.has(message.id)),
                    },
                }
            })
        },

        updateEntry: async (index: number, message: string, options = {}) => {
            const { verifySwipeId, updateFinished, updateStarted, timings, resetTimings } = options
            const data = get().data
            const chatEntry = data?.messages[index]
            if (!data || !chatEntry) return

            let chatSwipeId: number | undefined = chatEntry.swipes[chatEntry.swipe_id]?.id
            let updateState = true

            if (verifySwipeId) {
                updateState = verifySwipeId === chatSwipeId
                if (!updateState) {
                    chatSwipeId = verifySwipeId
                }
            }

            if (!chatSwipeId) return

            const date = new Date()

            const updatedSwipe: ChatSwipeUpdated = {
                id: chatSwipeId,
                swipe: message,
            }
            if (updateFinished) updatedSwipe.gen_finished = date
            if (updateStarted) updatedSwipe.gen_started = date
            if (timings) updatedSwipe.timings = timings
            if (resetTimings) updatedSwipe.timings = null

            await db.mutate.updateChatSwipe(updatedSwipe)

            if (!updateState) return

            set((state) => {
                if (!state.data || state.data.id !== data.id) return state
                const entryIndex = state.data.messages.findIndex(
                    (entry) => entry.id === chatEntry.id
                )
                if (entryIndex === -1) return state
                const currentEntry = state.data.messages[entryIndex]
                const swipeIndex = currentEntry.swipes.findIndex(
                    (swipe) => swipe.id === chatSwipeId
                )
                if (swipeIndex === -1) return state

                const updatedStateSwipe: ChatSwipeState = {
                    ...currentEntry.swipes[swipeIndex],
                    swipe: message,
                    token_count: undefined,
                }
                if (updateFinished) updatedStateSwipe.gen_finished = date
                if (updateStarted) updatedStateSwipe.gen_started = date
                if (timings) updatedStateSwipe.timings = timings
                if (resetTimings) updatedStateSwipe.timings = null

                const swipes = [...currentEntry.swipes]
                swipes[swipeIndex] = updatedStateSwipe
                const messages = [...state.data.messages]
                messages[entryIndex] = { ...currentEntry, swipes: swipes }
                return { data: { ...state.data, messages: messages } }
            })
        },

        // returns true if overflowing right swipe, used to trigger generate
        swipe: async (index: number, direction: number, options?: { wrap?: boolean }) => {
            let messages = get()?.data?.messages
            if (!messages) return false
            messages = [...messages]
            const swipe_id = messages[index].swipe_id
            let target = swipe_id + direction
            const limit = messages[index].swipes.length - 1

            if (target < 0) {
                if (!options?.wrap) return false
                target = limit
            }
            if (target > limit) {
                if (!options?.wrap) return true
                target = 0
            }
            messages[index].swipe_id = target
            messages[index] = { ...messages[index] }
            set((state) => {
                if (state.data) {
                    return {
                        data: { ...state.data, messages: messages },
                    }
                } else return state
            })

            const entryId = messages[index].id
            await db.mutate.updateEntrySwipeId(entryId, target)

            return false
        },

        addSwipe: async (index: number, message: string = '') => {
            const messages = get().data?.messages
            if (!messages) return
            const entryId = messages[index].id

            const swipe = await db.mutate.createSwipe(entryId, message)
            if (swipe) messages[index].swipes.push(swipe)
            await db.mutate.updateEntrySwipeId(entryId, messages[index].swipes.length - 1)
            messages[index].swipe_id = messages[index].swipes.length - 1
            set((state) => ({
                data: state?.data ? { ...state.data, messages: messages } : state.data,
            }))
            return swipe?.id
        },

        getTokenCount: async (
            index: number,
            options = {
                lastImageOnly: false,
                addAttachments: false,
            }
        ) => {
            const messages = get()?.data?.messages
            if (!messages) return 0
            const message = messages[index]
            const swipe_id = message.swipe_id
            const swipe = message.swipes[swipe_id]
            const imageAttachments = options.addAttachments
                ? message.attachments.filter((item) => item.type === 'image')
                : []
            const selectedAttachments = options.lastImageOnly
                ? imageAttachments.slice(-1)
                : imageAttachments
            const attachmentCount = selectedAttachments.length

            const cached = swipeTokenCache.get(swipe.id)
            if (cached && cached.text === swipe.swipe && cached.attachmentCount === attachmentCount)
                return cached.count
            const getTokenCount = Tokenizer.getTokenizer()

            const new_token_count = await getTokenCount(
                swipe.swipe,
                selectedAttachments.map((item) => item.uri)
            )

            if (swipeTokenCache.size >= SWIPE_TOKEN_CACHE_LIMIT) swipeTokenCache.clear()
            swipeTokenCache.set(swipe.id, {
                text: swipe.swipe,
                attachmentCount: attachmentCount,
                count: new_token_count,
            })
            return new_token_count
        },
        setBuffer: (newBuffer: OutputBuffer) => set({ buffer: newBuffer }),

        insertBuffer: (data: string) =>
            set((state: ChatState) => ({
                buffer: { ...state.buffer, data: state.buffer.data + data },
            })),

        updateFromBuffer: async (cachedSwipeId) => {
            const NO_VALID_ENTRY = -1
            const index = get().data?.messages?.length
            const buffer = get().buffer
            const output = applyRegexScripts(buffer.data, 'assistant_output').result
            const updatedSwipe: ChatSwipeUpdated = {
                id: index ?? cachedSwipeId ?? NO_VALID_ENTRY,
                swipe: output,
            }
            if (updatedSwipe.id === NO_VALID_ENTRY) {
                Logger.error('Attempted to insert to buffer, but no valid entry was found!')
                return
            }
            if (buffer.timings) updatedSwipe.timings = buffer.timings
            if (!index) {
                // this means there is no chat loaded, we need to update the db anyways
                await db.mutate.updateChatSwipe(updatedSwipe)
            } else
                await get().updateEntry(index - 1, output, {
                    updateFinished: true,
                    verifySwipeId: cachedSwipeId,
                    timings: buffer.timings,
                })
        },
        insertLastToBuffer: () => {
            const message = get()?.data?.messages?.at(-1)
            if (!message) return
            const mes = message.swipes[message.swipe_id].swipe

            set((state: ChatState) => ({ ...state, buffer: { ...state.buffer, data: mes } }))
        },
        setRegenCache: () => {
            const messages = get()?.data?.messages
            const message = messages?.[messages.length - 1]
            if (!messages || !message) return
            message.swipes[message.swipe_id].regen_cache = message.swipes[message.swipe_id].swipe
            messages[messages.length - 1] = message
            set((state) => ({
                data: state?.data ? { ...state.data, messages: messages } : state.data,
            }))
        },
        getRegenCache: () => {
            const messages = get()?.data?.messages
            const message = messages?.[messages.length - 1]
            if (!messages || !message) return ''
            return message.swipes[message.swipe_id].regen_cache ?? ''
        },
        resetRegenCache: () => {
            const messages = get()?.data?.messages
            const message = messages?.[messages.length - 1]
            if (!messages || !message) return
            message.swipes[message.swipe_id].regen_cache = ''
            messages[messages.length - 1] = message
            set((state) => ({
                data: state?.data ? { ...state.data, messages: messages } : state.data,
            }))
        },
        removeAttachment: async (index: number, attachmentId: number) => {
            const entryId = get().data?.messages[index]?.id
            if (!entryId) return
            await db.mutate.deleteAttachment(attachmentId)
            set((state) => {
                if (!state.data) return state
                return {
                    data: {
                        ...state.data,
                        messages: state.data.messages.map((message) =>
                            message.id === entryId
                                ? {
                                      ...message,
                                      attachments: message.attachments.filter(
                                          (item) => item.id !== attachmentId
                                      ),
                                  }
                                : message
                        ),
                    },
                }
            })
        },
        renameChat: (chatId: number, name: string) => {
            const data = get().data
            if (!data) return
            if (data.id === chatId)
                set({
                    data: { ...data, name: name },
                })
            db.mutate.renameChat(chatId, name)
        },
        applyCurrentPersona: async (userId: number, userName: string) => {
            const data = get().data
            const normalizedName = userName.trim()
            if (!data || !userId || !normalizedName) return false

            await db.mutate.applyPersona(data.id, userId, normalizedName)
            set((state) => {
                if (!state.data || state.data.id !== data.id) return state
                return {
                    data: {
                        ...state.data,
                        user_id: userId,
                        messages: state.data.messages.map((message) =>
                            message.is_user ? { ...message, name: normalizedName } : message
                        ),
                    },
                }
            })
            return true
        },
    }))

    export namespace db {
        export namespace query {
            export const chat = async (chatId: number) => {
                // Full chats can hold thousands of swipes; read off the JS thread.
                const chat = await readDb.query.chats.findFirst({
                    where: eq(chats.id, chatId),
                    with: {
                        messages: {
                            orderBy: chatEntries.order,
                            with: {
                                swipes: {
                                    orderBy: chatSwipes.id,
                                },
                                attachments: true,
                            },
                        },
                    },
                })
                if (chat) return { ...chat }
            }

            export const chatNewestId = async (charId: number): Promise<number | undefined> => {
                const result = await database.query.chats.findFirst({
                    orderBy: desc(chats.last_modified),
                    where: eq(chats.character_id, charId),
                })
                return result?.id
            }

            export const chatNewest = async () => {
                const result = await database.query.chats.findFirst({
                    orderBy: desc(chats.last_modified),
                })
                return result
            }

            export const chatList = async (charId: number) => {
                const result = await database
                    .select({
                        ...getTableColumns(chats),
                        entryCount: count(chatEntries.id),
                    })
                    .from(chats)
                    .leftJoin(chatEntries, eq(chats.id, chatEntries.chat_id))
                    .groupBy(chats.id)
                    .where(eq(chats.character_id, charId))
                return result
            }

            export const chatListQuery = (charId: number) => {
                return database
                    .select({
                        ...getTableColumns(chats),
                        entryCount: count(chatEntries.id),
                    })
                    .from(chats)
                    .leftJoin(chatEntries, eq(chats.id, chatEntries.chat_id))
                    .groupBy(chats.id)
                    .where(eq(chats.character_id, charId))
                    .orderBy(desc(chats.last_modified))
            }

            export const chatExists = async (chatId: number) => {
                return await database.query.chats.findFirst({ where: eq(chats.id, chatId) })
            }

            export const searchChat = async (
                query: string,
                charId: number
            ): Promise<ChatSearchResult[]> => {
                const swipesWithIndex = sql`
                    SELECT
                        ${chatSwipes.id} AS swipeId,
                        ${chatSwipes.entry_id} AS entryId,
                        ${chatSwipes.swipe},
                        ${chatSwipes.send_date} AS sendDate,
                        ROW_NUMBER() OVER (PARTITION BY ${chatSwipes.entry_id} ORDER BY ${chatSwipes.id}) AS swipeIndex
                    FROM ${chatSwipes}
                    `

                const result = (await database
                    .select({
                        swipeId: sql`swipeId`,
                        chatId: chatEntries.chat_id,
                        chatEntryId: chatEntries.id,
                        chatName: chats.name,
                        swipe: sql`swipe`,
                        sendDate: sql`sendDate`,
                    })
                    .from(chatEntries)
                    .innerJoin(
                        sql`(${swipesWithIndex}) AS swi`,
                        sql`swi.entryId = ${chatEntries.id} AND swi.swipeIndex = ${chatEntries.swipe_id} + 1`
                    )
                    .innerJoin(chats, eq(chatEntries.chat_id, chats.id))
                    .where(and(like(sql`swipe`, `%${query}%`), eq(chats.character_id, charId)))
                    .orderBy(sql`sendDate`)
                    .limit(100)) as ChatSearchQueryResult[]

                return result.map((item) => {
                    return { ...item, sendDate: new Date(item.sendDate * 1000) }
                })
            }

            export const chatWithoutId = async (chatId: number, limit?: number) => {
                return await database.query.chats.findFirst({
                    where: eq(chats.id, chatId),
                    columns: { id: false },
                    with: {
                        messages: {
                            columns: { id: false },
                            orderBy: chatEntries.order,
                            with: {
                                swipes: {
                                    columns: { id: false },
                                },
                                attachments: {
                                    columns: { id: false },
                                },
                            },
                            ...(limit && { limit: limit }),
                        },
                    },
                })
            }
        }
        export namespace mutate {
            export const createChat = async (charId: number) => {
                const card = await Characters.db.query.card(charId)
                if (!card) {
                    Logger.error('Character does not exist!')
                    return
                }
                const userId = Characters.useUserStore.getState().id
                return await database.transaction(async (tx) => {
                    const [{ chatId }] = await tx
                        .insert(chats)
                        .values({
                            character_id: charId,
                            user_id: userId ?? null,
                        })
                        .returning({ chatId: chats.id })

                    if (mmkv.getBoolean(AppSettings.CreateFirstMes)) {
                        const greetings = [
                            card.first_mes ?? '',
                            ...card.alternate_greetings.map((item) => item.greeting),
                        ].filter((item) => item)

                        if (greetings.length > 0) {
                            const [{ entryId }] = await tx
                                .insert(chatEntries)
                                .values({
                                    chat_id: chatId,
                                    is_user: false,
                                    name: card.name ?? '',
                                    order: 0,
                                })
                                .returning({ entryId: chatEntries.id })

                            await tx.insert(chatSwipes).values(
                                greetings.map((item) => ({
                                    entry_id: entryId,
                                    swipe: convertToFormatInstruct(replaceMacros(item)),
                                }))
                            )
                        }
                    }

                    await tx
                        .update(characters)
                        .set({ last_modified: Date.now() })
                        .where(eq(characters.id, charId))
                    return chatId
                })
            }

            export const updateChatModified = async (chatID: number) => {
                const chat = await database.query.chats.findFirst({ where: eq(chats.id, chatID) })
                if (chat?.character_id) {
                    await Characters.db.mutate.updateModified(chat.character_id)
                }
                await database
                    .update(chats)
                    .set({ last_modified: Date.now() })
                    .where(eq(chats.id, chatID))
            }

            export const createEntry = async (
                chatId: number,
                name: string,
                isUser: boolean,
                order: number,
                message: string,
                attachments: string[] = []
            ) => {
                const [{ entryId }] = await database
                    .insert(chatEntries)
                    .values({
                        chat_id: chatId,
                        name: name,
                        is_user: isUser,
                        order: order,
                    })
                    .returning({ entryId: chatEntries.id })
                await database
                    .insert(chatSwipes)
                    .values({ swipe: replaceMacros(message), entry_id: entryId })

                await Promise.all(
                    attachments.map(async (uri) => {
                        await createAttachment(entryId, uri)
                    })
                )

                const entry = await database.query.chatEntries.findFirst({
                    where: eq(chatEntries.id, entryId),
                    with: { swipes: true, attachments: true },
                })

                await updateChatModified(chatId)
                return entry
            }

            export const updateEntryModified = async (entryId: number) => {
                const entry = await database.query.chatEntries.findFirst({
                    where: eq(chatEntries.id, entryId),
                })
                if (entry?.chat_id) {
                    await updateChatModified(entry.chat_id)
                }
            }

            export const createSwipe = async (entryId: number, message: string) => {
                const [swipe] = await database
                    .insert(chatSwipes)
                    .values({
                        entry_id: entryId,
                        swipe: replaceMacros(message),
                    })
                    .returning()
                await updateEntryModified(entryId)
                return swipe
            }

            export const updateEntrySwipeId = async (entryId: number, swipeId: number) => {
                await updateEntryModified(entryId)
                await database
                    .update(chatEntries)
                    .set({ swipe_id: swipeId })
                    .where(eq(chatEntries.id, entryId))
            }

            export const updateChatSwipe = async (chatSwipe: ChatSwipeUpdated) => {
                await database
                    .update(chatSwipes)
                    .set(chatSwipe)
                    .where(eq(chatSwipes.id, chatSwipe.id))
                const swipe = await database.query.chatSwipes.findFirst({
                    where: eq(chatSwipes.id, chatSwipe.id),
                })
                if (swipe?.entry_id) updateEntryModified(swipe.entry_id)
            }

            export const deleteChat = async (chatId: number) => {
                const entries = await database.query.chatEntries.findMany({
                    where: eq(chatEntries.chat_id, chatId),
                    columns: { id: true },
                })
                const entryIds = entries.map((entry) => entry.id)
                const attachments = entryIds.length
                    ? await database.query.chatAttachments.findMany({
                          where: inArray(chatAttachments.chat_entry_id, entryIds),
                      })
                    : []
                await updateChatModified(chatId)
                await database.delete(chats).where(eq(chats.id, chatId))
                await Promise.all(attachments.map((item) => Promise.resolve(deleteFile(item.uri))))
            }

            export const deleteChatEntries = async (entryIds: number[]) => {
                if (entryIds.length === 0) return
                const entries = await database.query.chatEntries.findMany({
                    where: inArray(chatEntries.id, entryIds),
                })
                const attachments = await database.query.chatAttachments.findMany({
                    where: inArray(chatAttachments.chat_entry_id, entryIds),
                })

                await database.transaction(async (tx) => {
                    const chatIds = [...new Set(entries.map((entry) => entry.chat_id))]
                    for (const chatId of chatIds) {
                        await tx
                            .update(chats)
                            .set({ last_modified: Date.now() })
                            .where(eq(chats.id, chatId))
                    }
                    await tx.delete(chatEntries).where(inArray(chatEntries.id, entryIds))
                })

                // Delete backing files only after the database commit. Failed deletes are harmless
                // orphans; deleting before commit could leave live rows pointing at missing files.
                await Promise.all(attachments.map((item) => Promise.resolve(deleteFile(item.uri))))
            }

            export const deleteChatEntry = async (entryId: number) => {
                await deleteChatEntries([entryId])
            }

            export const cloneChat = async (
                chat: NonNullable<Awaited<ReturnType<typeof query.chatWithoutId>>>,
                lorebookIds: number[] = []
            ) => {
                chat.last_modified = Date.now()
                const copiedUris: string[] = []

                try {
                    // Every clone owns its files. Sharing attachment URIs would make deleting one
                    // chat corrupt the other.
                    for (const message of chat.messages) {
                        for (const attachment of message.attachments) {
                            const extension =
                                attachment.uri.split('.').pop()?.toLowerCase() || 'bin'
                            const uri = `${AppDirectory.Attachments}${randomUUID()}.${extension}`
                            if (!(await copyFile({ from: attachment.uri, to: uri }))) {
                                throw new Error(`Failed to copy attachment '${attachment.name}'`)
                            }
                            attachment.uri = uri
                            copiedUris.push(uri)
                        }
                    }

                    return await database.transaction(async (tx) => {
                        const { messages, ...chatRow } = chat
                        const [{ newChatId }] = await tx
                            .insert(chats)
                            .values(chatRow)
                            .returning({ newChatId: chats.id })

                        const entryRows = messages.map(({ swipes, attachments, ...entry }) => ({
                            ...entry,
                            chat_id: newChatId,
                        }))
                        const newEntryIds = entryRows.length
                            ? await tx
                                  .insert(chatEntries)
                                  .values(entryRows)
                                  .returning({ newEntryId: chatEntries.id })
                            : []

                        const swipes = messages.flatMap((message, index) =>
                            message.swipes.map((swipe) => ({
                                ...swipe,
                                entry_id: newEntryIds[index].newEntryId,
                            }))
                        )
                        if (swipes.length) await tx.insert(chatSwipes).values(swipes)

                        const attachments = messages.flatMap((message, index) =>
                            message.attachments.map((attachment) => ({
                                ...attachment,
                                chat_entry_id: newEntryIds[index].newEntryId,
                            }))
                        )
                        if (attachments.length) await tx.insert(chatAttachments).values(attachments)
                        if (lorebookIds.length) {
                            await tx.insert(chatLorebooks).values(
                                lorebookIds.map((lorebookId) => ({
                                    chat_id: newChatId,
                                    lorebook_id: lorebookId,
                                }))
                            )
                        }
                        return newChatId
                    })
                } catch (error) {
                    await Promise.all(copiedUris.map((uri) => Promise.resolve(deleteFile(uri))))
                    throw error
                }
            }

            export const cloneChatFromId = async (chatId: number, limit?: number) => {
                const result = await query.chatWithoutId(chatId, limit)
                if (!result) return

                result.last_modified = Date.now()
                const lorebookLinks = await database.query.chatLorebooks.findMany({
                    where: eq(chatLorebooks.chat_id, chatId),
                    columns: { lorebook_id: true },
                })
                const newChatid = await cloneChat(
                    result,
                    lorebookLinks.map((link) => link.lorebook_id)
                )
                return newChatid
            }

            export const renameChat = async (chatId: number, name: string) => {
                await database.update(chats).set({ name: name }).where(eq(chats.id, chatId))
            }

            export const updateUser = async (chatId: number, userId: number) => {
                await database.update(chats).set({ user_id: userId }).where(eq(chats.id, chatId))
            }

            export const applyPersona = async (
                chatId: number,
                userId: number,
                userName: string
            ) => {
                await database.transaction(async (tx) => {
                    await tx.update(chats).set({ user_id: userId }).where(eq(chats.id, chatId))
                    await tx
                        .update(chatEntries)
                        .set({ name: userName })
                        .where(and(eq(chatEntries.chat_id, chatId), eq(chatEntries.is_user, true)))
                })
            }

            export const createAttachment = async (entryId: number, uri: string) => {
                const attachmentId = randomUUID()
                const info = fileInfo(uri)
                if (!info.exists) return

                const name = uri.split('/').pop() ?? 'unknown'
                const extension = name.split('.').pop()?.toLowerCase()
                const mimeType = mime.getType(uri)
                const type = mimeType?.split('/')?.[0]
                if (!name || !extension || !mimeType || !type || !validExtensionTypes(type)) return
                const newURI = AppDirectory.Attachments + attachmentId + '.' + extension
                if (!(await copyFile({ from: uri, to: newURI }))) return
                try {
                    const [attachment] = await database
                        .insert(chatAttachments)
                        .values({
                            type: type,
                            name: name,
                            chat_entry_id: entryId,
                            uri: newURI,
                            mime_type: mimeType,
                        })
                        .returning()
                    return attachment
                } catch (error) {
                    await Promise.resolve(deleteFile(newURI))
                    throw error
                }
            }

            export const deleteAttachment = async (attachmentId: number) => {
                const attachment = await database.query.chatAttachments.findFirst({
                    where: eq(chatAttachments.id, attachmentId),
                })
                await database.delete(chatAttachments).where(eq(chatAttachments.id, attachmentId))
                if (attachment) await Promise.resolve(deleteFile(attachment.uri))
            }

            export const updateScrollOffset = async (chatId: number, scrollOffset: number) => {
                await database
                    .update(chats)
                    .set({ scroll_offset: scrollOffset })
                    .where(eq(chats.id, chatId))
            }
        }
    }

    export const useEntryData = (index: number) => {
        // TODO: Investigate if dummyEntry is dangerous
        const entry = useChatState((state) => state?.data?.messages?.[index])
        return entry ?? dummyEntry
    }

    export const useSwipes = () => {
        const { swipeChat, addSwipe } = Chats.useChatState(
            useShallow((state) => ({
                swipeChat: state.swipe,
                addSwipe: state.addSwipe,
            }))
        )
        return { swipeChat, addSwipe }
    }

    export const useSwipeData = (index: number) => {
        const message = useEntryData(index)
        const { swipe, swipeText, swipeId, swipeIndex, swipesLength } = useChatState(
            useShallow((state) => ({
                ...getBoundedSwipeData(state?.data?.messages?.[index] ?? message),
            }))
        )
        return { swipeId, swipe, swipeText, swipeIndex, swipesLength }
    }

    const getBoundedSwipeData = (message: ChatEntry) => {
        const swipesLength = message.swipes.length
        const swipeIndex =
            swipesLength > 0 ? Math.min(Math.max(message.swipe_id ?? 0, 0), swipesLength - 1) : 0
        const swipe = message.swipes[swipeIndex] ?? dummyEntry.swipes[0]
        const swipeText = swipe.swipe ?? ''
        const swipeId = swipe.id

        return {
            swipe,
            swipeText,
            swipeId,
            swipeIndex,
            swipesLength,
        }
    }

    export const useChat = () => {
        const { loadChat, unloadChat, chat, chatId, deleteChat, chatLength } = Chats.useChatState(
            useShallow((state) => ({
                loadChat: state.load,
                unloadChat: state.reset,
                chat: state.data,
                chatId: state.data?.id,
                deleteChat: state.delete,
                chatLength: state.data?.messages.length,
            }))
        )
        return { chat, loadChat, unloadChat, deleteChat, chatId, chatLength }
    }

    export const useEntry = () => {
        const { addEntry, deleteEntry, deleteEntries, updateEntry } = Chats.useChatState(
            useShallow((state) => ({
                addEntry: state.addEntry,
                deleteEntry: state.deleteEntry,
                deleteEntries: state.deleteEntries,
                updateEntry: state.updateEntry,
            }))
        )
        return { addEntry, deleteEntry, deleteEntries, updateEntry }
    }

    export const useBuffer = () => {
        const { buffer } = Chats.useChatState(
            useShallow((state) => ({
                buffer: state.buffer,
            }))
        )
        return { buffer }
    }

    export const dummyEntry: ChatEntry = {
        id: 0,
        chat_id: -1,
        name: '',
        is_user: false,
        order: -1,
        swipe_id: 0,
        swipes: [
            {
                id: -1,
                entry_id: -1,
                swipe: '',
                send_date: new Date(),
                gen_started: new Date(),
                gen_finished: new Date(),
                timings: null,
            },
        ],
        attachments: [],
    }

    const validExtensionTypes = (type: string) => {
        //TODO: Add document, eg application/pdf or text/plain
        return type === 'audio' || type === 'image'
    }
}
