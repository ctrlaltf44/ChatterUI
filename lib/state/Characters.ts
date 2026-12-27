import { extractPngTextChunk, replacePngTextChunk } from '@vali98/react-native-png-utils'
import {
    and,
    asc,
    count,
    desc,
    eq,
    exists,
    gte,
    inArray,
    like,
    notExists,
    notInArray,
    or,
    sql,
} from 'drizzle-orm'
import { Asset } from 'expo-asset'
import * as DocumentPicker from 'expo-document-picker'
import { Directory, File, Paths } from 'expo-file-system'
import { useEffect } from 'react'
import { z } from 'zod'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import Alert from '@components/views/Alert'
import { db as database, readDb } from '@db'
import { Tokenizer } from '@lib/engine/Tokenizer'
import { Storage } from '@lib/enums/Storage'
import { useAsyncLiveQuery } from '@lib/hooks/AsyncLiveQuery'
import {
    copyFile,
    deleteFile,
    fileExists,
    assertImportSize,
    assertLocalImportFile,
    readBase64Async,
    readImportText,
    saveStringToDownload,
    writeBase64File,
    writeResponseToFile,
} from '@lib/utils/File'
import { replaceMacroBase } from '@lib/utils/Macros'
import {
    characterGreetings,
    characterLorebooks,
    characterTags,
    characters,
    chatAttachments,
    chatEntries,
    chatSwipes,
    chats,
    tags,
} from 'db/schema'

import type {
    ChatFilter,
    FavoriteFilter,
    SearchOrder,
    SearchScope,
    SearchType,
    TagMatch,
} from './CharacterSorter'
import { Logger } from './Logger'
import { Lorebooks, characterBookSchema } from './Lorebooks'
import { createMMKVStorage } from '../storage/MMKV'
import { CharacterDraft, normalizeCharacterDraft } from '../utils/CharacterDraft'
import { parseSillyTavernChat, parseSillyTavernSettings } from '../utils/SillyTavernLibrary'

export type CharInfo = {
    name: string
    creator: string
    description: string
    favorite: boolean
    id: number
    image_id: number
    last_modified: number
    tags: string[]
    latestChat?: number
    lastChatModified: number
    chatCount: number
    messageCount: number
}

export type CharacterImportProgress = {
    current: number
    total: number
    name: string
}

export type CharacterImportSummary = {
    selected: number
    imported: number
    skipped: number
    failed: number
    chatsImported: number
    chatsSkipped: number
    chatsFailed: number
    messagesImported: number
}

type CharacterCreateMetadata = {
    favorite?: boolean
}

export type CharacterTokenCache = {
    otherName: string
    description_length: number
    examples_length: number
    personality_length: number
    scenario_length: number
    system_prompt_length: number
}

type CharacterCardState = {
    card?: CharacterCardData
    tokenCache: CharacterTokenCache | undefined
    id: number | undefined
    updateCard: (card: CharacterCardData) => void
    setCard: (id: number) => Promise<string | undefined>
    unloadCard: () => void
    getImage: () => string
    updateImage: (sourceURI: string) => void
    getCache: (otherName: string) => Promise<CharacterTokenCache>
}

export type CharacterCardData = Awaited<ReturnType<typeof Characters.db.query.cardQuery>>

const characterUrlImportHeaders = {
    Accept: 'image/png, application/json;q=0.9, */*;q=0.8',
}

const getUrlPath = (url: URL) => url.pathname.replace(/^\/+|\/+$/g, '')

const getBotbooruImportUrl = (url: URL) => {
    const path = getUrlPath(url)
    const characterMatch = path.match(/^(?:character|post)\/(\d+)(?:-.+)?$/i)
    if (characterMatch) return `https://${url.host}/download/png/${characterMatch[1]}`

    const downloadMatch = path.match(/^download\/(?:png|json)\/(.+)$/i)
    if (downloadMatch) return url.toString()

    return undefined
}

const getChubCharacterPath = (url: URL) => {
    const path = getUrlPath(url)
    const characterMatch = path.match(/^characters\/(.+)$/i)
    if (characterMatch) return characterMatch[1]
    const apiMatch = path.match(/^api\/characters\/(.+)$/i)
    if (apiMatch) return apiMatch[1]
    if (!url.hostname.includes('.')) return path
    return undefined
}

const isUnsafeImportHostname = (hostname: string) => {
    const host = hostname.toLowerCase().replace(/^\[|\]$/g, '')
    if (host === 'localhost' || host.endsWith('.localhost') || host === '::1') return true
    if (/^(?:fc|fd|fe[89ab])/i.test(host) || host.startsWith('::ffff:')) return true
    const parts = host.split('.').map(Number)
    if (
        parts.length !== 4 ||
        parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)
    )
        return false
    return (
        parts[0] === 0 ||
        parts[0] === 10 ||
        parts[0] === 127 ||
        (parts[0] === 169 && parts[1] === 254) ||
        (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) ||
        (parts[0] === 192 && parts[1] === 168) ||
        parts[0] >= 224
    )
}

const validateCharacterImportUrl = (input: string) => {
    const url = new URL(input)
    if (url.protocol !== 'https:' && url.protocol !== 'http:') {
        throw new Error('Only HTTP(S) character URLs are allowed')
    }
    if (url.username || url.password) throw new Error('Character URLs cannot contain credentials')
    if (isUnsafeImportHostname(url.hostname)) {
        throw new Error('Private and loopback character URLs are not allowed')
    }
    return url
}

const fetchCharacterResource = async <T>(
    url: string,
    consume: (response: Response) => Promise<T>,
    init?: RequestInit
) => {
    validateCharacterImportUrl(url)
    const controller = new AbortController()
    const timeout = setTimeout(() => controller.abort(), 30_000)
    try {
        let currentUrl = validateCharacterImportUrl(url).toString()
        for (let redirects = 0; redirects <= 5; redirects++) {
            const response = await fetch(currentUrl, {
                ...init,
                redirect: 'manual',
                signal: controller.signal,
            })
            const finalUrl = validateCharacterImportUrl(response.url || currentUrl).toString()
            if (response.status >= 300 && response.status < 400) {
                const location = response.headers.get('location')
                if (!location) throw new Error('Redirect did not include a destination')
                await response.body?.cancel()
                currentUrl = validateCharacterImportUrl(
                    new URL(location, finalUrl).toString()
                ).toString()
                continue
            }
            return await consume(response)
        }
        throw new Error('Character URL redirected too many times')
    } finally {
        clearTimeout(timeout)
        controller.abort()
    }
}

const getChubImportUrl = async (url: URL) => {
    const characterPath = getChubCharacterPath(url)
    if (!characterPath) return undefined

    const apiUrl = `https://api.chub.ai/api/characters/${characterPath}?full=false`
    return fetchCharacterResource(
        apiUrl,
        async (response) => {
            if (!response.ok) throw new Error(`Chub API returned ${response.status}`)
            const data = await response.json()
            const downloadUrl = data?.node?.max_res_url
            if (typeof downloadUrl !== 'string' || !downloadUrl) {
                throw new Error('Chub did not return a character card image URL')
            }
            return validateCharacterImportUrl(downloadUrl).toString()
        },
        { headers: characterUrlImportHeaders }
    )
}

const resolveCharacterImportUrl = async (input: string) => {
    const trimmed = input.trim()
    if (!trimmed) throw new Error('URL cannot be empty')

    const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
    const url = validateCharacterImportUrl(normalized)
    const host = url.hostname.replace(/^www\./i, '').toLowerCase()

    if (host === 'botbooru.com') {
        const importUrl = getBotbooruImportUrl(url)
        if (importUrl) return importUrl
    }

    if (host === 'chub.ai' || host === 'www.chub.ai' || host === 'api.chub.ai') {
        const importUrl = await getChubImportUrl(url)
        if (importUrl) return importUrl
    }

    if (url.pathname.match(/\.(png|json)(?:$|\?)/i)) return url.toString()
    return url.toString()
}

const responseLooksLikePNG = (contentType: string, url: string) =>
    contentType.includes('image/png') ||
    url.match(/\.png(?:$|\?)/i) ||
    url.includes('/download/png/')

type CharacterListQueryOptions = {
    type: 'character' | 'user'
    orderBy: SearchType
    direction: SearchOrder
    searchFilter: string
    searchScope: SearchScope
    searchTags: string[]
    tagMatch: TagMatch
    hiddenTags: string[]
    chatFilter: ChatFilter
    favoriteFilter: FavoriteFilter
}

const buildCharacterListWhere = ({
    type,
    searchFilter,
    searchScope,
    searchTags,
    tagMatch,
    hiddenTags,
    chatFilter,
    favoriteFilter,
}: CharacterListQueryOptions) => {
    const trimmedSearch = searchFilter.trim()
    const searchPattern = `%${trimmedSearch}%`
    const tagSearch = exists(
        database
            .select({ id: characterTags.character_id })
            .from(characterTags)
            .innerJoin(tags, eq(characterTags.tag_id, tags.id))
            .where(
                and(eq(characterTags.character_id, characters.id), like(tags.tag, searchPattern))
            )
    )
    const contentSearch = or(
        like(characters.description, searchPattern),
        like(characters.personality, searchPattern),
        like(characters.scenario, searchPattern),
        like(characters.first_mes, searchPattern),
        like(characters.mes_example, searchPattern),
        like(characters.creator_notes, searchPattern),
        like(characters.system_prompt, searchPattern)
    )
    const textSearch = !trimmedSearch
        ? undefined
        : searchScope === 'name'
          ? like(characters.name, searchPattern)
          : searchScope === 'creator'
            ? like(characters.creator, searchPattern)
            : searchScope === 'content'
              ? contentSearch
              : or(
                    like(characters.name, searchPattern),
                    like(characters.creator, searchPattern),
                    contentSearch,
                    tagSearch
                )
    const hidden =
        hiddenTags.length > 0
            ? notExists(
                  database
                      .select({ id: characterTags.character_id })
                      .from(characterTags)
                      .innerJoin(tags, eq(characterTags.tag_id, tags.id))
                      .where(
                          and(
                              eq(characterTags.character_id, characters.id),
                              inArray(tags.tag, hiddenTags)
                          )
                      )
              )
            : undefined
    const filteredTags =
        searchTags.length === 0
            ? undefined
            : tagMatch === 'any'
              ? exists(
                    database
                        .select({ id: characterTags.character_id })
                        .from(characterTags)
                        .innerJoin(tags, eq(characterTags.tag_id, tags.id))
                        .where(
                            and(
                                eq(characterTags.character_id, characters.id),
                                inArray(tags.tag, searchTags)
                            )
                        )
                )
              : gte(
                    database
                        .select({ count: sql<number>`count(*)` })
                        .from(characterTags)
                        .innerJoin(tags, eq(characterTags.tag_id, tags.id))
                        .where(
                            and(
                                eq(characterTags.character_id, characters.id),
                                inArray(tags.tag, searchTags)
                            )
                        ),
                    searchTags.length
                )
    const chatQuery = database
        .select({ id: chats.id })
        .from(chats)
        .where(eq(chats.character_id, characters.id))
    const chat =
        chatFilter === 'started'
            ? exists(chatQuery)
            : chatFilter === 'unstarted'
              ? notExists(chatQuery)
              : undefined

    const favorite = favoriteFilter === 'favorites' ? eq(characters.favorite, true) : undefined

    return and(eq(characters.type, type), textSearch, hidden, filteredTags, chat, favorite)
}

const characterLastChatModified = () =>
    sql<number>`coalesce((select max(character_chat.last_modified) from chats character_chat where character_chat.character_id = "characters"."id"), 0)`
const characterChatCount = () =>
    sql<number>`(select count(*) from chats character_chat where character_chat.character_id = "characters"."id")`
const characterMessageCount = () =>
    sql<number>`(select count(*) from chat_entries character_entry inner join chats character_chat on character_entry.chat_id = character_chat.id where character_chat.character_id = "characters"."id")`

const getCharacterListOrder = (orderBy: SearchType, direction: SearchOrder) => {
    const dir = direction === 'asc' ? asc : desc
    if (orderBy === 'last_chat') {
        return [dir(characterLastChatModified()), asc(characters.name)]
    }
    if (orderBy === 'chat_count') return [dir(characterChatCount()), asc(characters.name)]
    if (orderBy === 'message_count') return [dir(characterMessageCount()), asc(characters.name)]
    if (orderBy === 'favorite') return [dir(characters.favorite), asc(characters.name)]
    if (orderBy === 'name') return [dir(characters.name), asc(characters.id)]
    if (orderBy === 'creator') return [dir(characters.creator), asc(characters.name)]
    if (orderBy === 'created') return [dir(characters.id)]
    return [dir(characters.last_modified), asc(characters.name)]
}

export namespace Characters {
    let latestUserCardRequest = 0
    let latestCharacterCardRequest = 0

    export const useUserStore = create<CharacterCardState>()(
        persist(
            (set, get) => ({
                id: undefined,
                card: undefined,
                tokenCache: undefined,
                setCard: async (id: number) => {
                    const request = ++latestUserCardRequest
                    const card = await db.query.card(id)
                    if (card && request === latestUserCardRequest) {
                        set({ card: card, id: id, tokenCache: undefined })
                    }
                    return card?.name
                },
                unloadCard: () => {
                    latestUserCardRequest++
                    set({
                        id: undefined,
                        card: undefined,
                        tokenCache: undefined,
                    })
                },
                updateCard: (card: CharacterCardData) => {
                    set({ card })
                },
                getImage: () => {
                    return getImageDir(get().card?.image_id ?? 0)
                },
                updateImage: async (sourceURI: string) => {
                    const id = get().id
                    const oldImageID = get().card?.image_id
                    const card = get().card
                    if (!id || !oldImageID || !card) {
                        Logger.errorToast('Could not get data, something very wrong has happened!')
                        return
                    }
                    const imageID = Date.now()
                    await copyImage(sourceURI, imageID)
                    try {
                        await db.mutate.updateCardField('image_id', imageID, id)
                    } catch (error) {
                        await deleteImage(imageID)
                        throw error
                    }
                    await deleteImage(oldImageID)
                    card.image_id = imageID
                    set({ card })
                },
                getCache: async (userName: string) => {
                    const cache = get().tokenCache
                    if (cache && cache?.otherName === userName) return cache

                    const card = get().card
                    if (!card)
                        return {
                            otherName: userName,
                            description_length: 0,
                            examples_length: 0,
                            personality_length: 0,
                            scenario_length: 0,
                            system_prompt_length: 0,
                        }
                    const description = replaceMacros(card.description)
                    const examples = replaceMacros(card.mes_example)
                    const personality = replaceMacros(card.personality)
                    const scenario = replaceMacros(card.scenario)
                    const systemPrompt = replaceMacros(card.system_prompt)

                    const getTokenCount = Tokenizer.getTokenizer()

                    const newCache: CharacterTokenCache = {
                        otherName: userName,
                        description_length: await getTokenCount(description),
                        examples_length: await getTokenCount(examples),
                        personality_length: await getTokenCount(personality),
                        scenario_length: await getTokenCount(scenario),
                        system_prompt_length: await getTokenCount(systemPrompt),
                    }

                    set({ tokenCache: newCache })
                    return newCache
                },
            }),
            {
                name: Storage.UserCard,
                storage: createMMKVStorage(),
                version: 2,
                partialize: (state) => ({ id: state.id, card: state.card }),
                migrate: async (persistedState: any, version) => {
                    if (version === 1) {
                        // migration from CharacterCardV2 to CharacterCardData
                        Logger.info('Migrating User Store to v2')
                        persistedState.id = undefined
                        persistedState.card = undefined
                    }
                },
            }
        )
    )

    export const useCharacterStore = create<CharacterCardState>()((set, get) => ({
        id: undefined,
        card: undefined,
        tokenCache: undefined,
        setCard: async (id: number) => {
            const request = ++latestCharacterCardRequest
            const card = await db.query.card(id)
            if (request === latestCharacterCardRequest) {
                set({ card: card, id: id, tokenCache: undefined })
            }
            return card?.name
        },
        updateCard: (card: CharacterCardData) => {
            set({ card })
        },
        unloadCard: () => {
            latestCharacterCardRequest++
            set({
                id: undefined,
                card: undefined,
                tokenCache: undefined,
            })
        },
        getImage: () => {
            return getImageDir(get().card?.image_id ?? 0)
        },
        updateImage: async (sourceURI: string) => {
            const id = get().id
            const oldImageID = get().card?.image_id
            const card = get().card
            if (!id || !oldImageID || !card) {
                Logger.errorToast('Could not get data, something very wrong has happned!')
                return
            }
            const imageID = Date.now()
            await copyImage(sourceURI, imageID)
            try {
                await db.mutate.updateCardField('image_id', imageID, id)
            } catch (error) {
                await deleteImage(imageID)
                throw error
            }
            await deleteImage(oldImageID)
            card.image_id = imageID
            set({ card })
        },
        getCache: async (charName: string) => {
            const cache = get().tokenCache
            const card = get().card
            if (cache?.otherName && cache.otherName === useUserStore.getState().card?.name)
                return cache

            if (!card)
                return {
                    otherName: charName,
                    description_length: 0,
                    examples_length: 0,
                    personality_length: 0,
                    scenario_length: 0,
                    system_prompt_length: 0,
                }
            const description = replaceMacros(card.description)
            const examples = replaceMacros(card.mes_example)
            const personality = replaceMacros(card.personality)
            const scenario = replaceMacros(card.scenario)
            const systemPrompt = replaceMacros(card.system_prompt)

            const getTokenCount = Tokenizer.getTokenizer()

            const newCache = {
                otherName: charName,
                description_length: await getTokenCount(description),
                examples_length: await getTokenCount(examples),
                personality_length: await getTokenCount(personality),
                scenario_length: await getTokenCount(scenario),
                system_prompt_length: await getTokenCount(systemPrompt),
            }
            set({ tokenCache: newCache })
            return newCache
        },
    }))

    export namespace db {
        export namespace query {
            export const cardQuery = (charId: number) => {
                return readDb.query.characters.findFirst({
                    where: eq(characters.id, charId),
                    with: {
                        tags: {
                            columns: {
                                character_id: false,
                            },
                            with: {
                                tag: true,
                            },
                        },
                        alternate_greetings: true,
                    },
                })
            }

            export const card = async (charId: number): Promise<CharacterCardData | undefined> => {
                const data = await cardQuery(charId)
                return data
            }

            export const cardList = async (
                type: 'character' | 'user',
                orderBy: 'id' | 'modified' = 'id'
            ) => {
                const query = await database.query.characters.findMany({
                    columns: {
                        id: true,
                        name: true,
                        profile_name: true,
                        description: true,
                        image_id: true,
                        last_modified: true,
                    },
                    with: {
                        tags: {
                            columns: {
                                character_id: false,
                            },
                            with: {
                                tag: true,
                            },
                        },
                        chats: {
                            columns: {
                                id: true,
                            },
                            limit: 1,
                            orderBy: desc(chats.last_modified),
                            with: {
                                messages: {
                                    columns: {
                                        id: true,
                                        name: true,
                                    },
                                    limit: 1,
                                    orderBy: desc(chatEntries.id),
                                    with: {
                                        swipes: {
                                            columns: {
                                                swipe: true,
                                            },
                                            orderBy: desc(chatSwipes.id),
                                            limit: 1,
                                        },
                                    },
                                },
                            },
                        },
                    },
                    where: (characters, { eq }) => eq(characters.type, type),
                    orderBy: orderBy === 'id' ? characters.id : desc(characters.last_modified),
                })

                return query.map((item) => ({
                    ...item,
                    latestChat: item.chats[0]?.id,
                    latestSwipe: item.chats[0]?.messages[0]?.swipes[0]?.swipe,
                    latestName: item.chats[0]?.messages[0]?.name,
                    last_modified: item.last_modified ?? 0,
                    tags: item.tags.map((item) => item.tag.tag),
                }))
            }

            export const cardListQuery = (
                type: 'character' | 'user',
                orderBy: 'id' | 'modified' = 'id'
            ) => {
                return readDb.query.characters.findMany({
                    columns: {
                        id: true,
                        name: true,
                        profile_name: true,
                        description: true,
                        image_id: true,
                        last_modified: true,
                    },
                    with: {
                        tags: {
                            columns: {
                                character_id: false,
                            },
                            with: {
                                tag: true,
                            },
                        },
                        chats: {
                            columns: {
                                id: true,
                            },
                            limit: 1,
                            orderBy: desc(chats.last_modified),
                            with: {
                                messages: {
                                    columns: {
                                        id: true,
                                        name: true,
                                    },
                                    limit: 1,
                                    orderBy: desc(chatEntries.id),
                                    with: {
                                        swipes: {
                                            columns: {
                                                swipe: true,
                                            },
                                            orderBy: desc(chatSwipes.id),
                                            limit: 1,
                                        },
                                    },
                                },
                            },
                        },
                    },
                    where: (characters, { eq }) => eq(characters.type, type),
                    orderBy: orderBy === 'id' ? characters.id : desc(characters.last_modified),
                })
            }

            export const cardListQueryWindow = (
                options: CharacterListQueryOptions,
                limit = 50,
                offset = 0
            ) => {
                return readDb.query.characters.findMany({
                    columns: {
                        id: true,
                        name: true,
                        creator: true,
                        description: true,
                        favorite: true,
                        image_id: true,
                        last_modified: true,
                    },
                    extras: {
                        lastChatModified: characterLastChatModified().as('last_chat_modified'),
                        chatCount: characterChatCount().as('chat_count'),
                        messageCount: characterMessageCount().as('message_count'),
                    },
                    where: buildCharacterListWhere(options),
                    with: {
                        tags: {
                            columns: {},
                            with: {
                                tag: true,
                            },
                        },
                        chats: {
                            columns: {
                                id: true,
                            },
                            limit: 1,
                            orderBy: desc(chats.last_modified),
                        },
                    },
                    orderBy: getCharacterListOrder(options.orderBy, options.direction),
                    limit: limit,
                    offset: offset,
                })
            }

            export const cardListCountQuery = (options: CharacterListQueryOptions) => {
                return readDb
                    .select({ count: count() })
                    .from(characters)
                    .where(buildCharacterListWhere(options))
            }

            export const firstCardId = async (type: 'character' | 'user') => {
                const result = await database.query.characters.findFirst({
                    columns: { id: true },
                    where: eq(characters.type, type),
                })
                return result?.id
            }

            export const cardCount = async (type: 'character' | 'user') => {
                const [result] = await database
                    .select({ count: count() })
                    .from(characters)
                    .where(eq(characters.type, type))
                return result?.count ?? 0
            }

            export const cardExists = async (charId: number) => {
                return await database.query.characters.findFirst({
                    where: eq(characters.id, charId),
                })
            }

            export const backgroundImageQuery = (charId: number) => {
                return database.query.characters.findFirst({
                    where: eq(characters.id, charId),
                    columns: { background_image: true },
                })
            }

            export const backgroundImage = async (charId: number) => {
                const result = await readDb.query.characters.findFirst({
                    where: eq(characters.id, charId),
                    columns: { background_image: true },
                })
                return result?.background_image ?? undefined
            }
        }

        export namespace mutate {
            export const createCard = async (
                name: string,
                type: 'user' | 'character' = 'character'
            ) => {
                const { data } = createBlankV2Card(name)

                const [{ id }] = await database
                    .insert(characters)
                    .values({
                        ...data,
                        type: type,
                        profile_name: type === 'user' ? name : '',
                    })
                    .returning({ id: characters.id })
                return id
            }

            export const updateCard = async (card: CharacterCardData, cardID: number) => {
                if (!card) return false

                try {
                    await database.transaction(async (tx) => {
                        await tx
                            .update(characters)
                            .set({
                                description: card.description,
                                first_mes: card.first_mes,
                                name: card.name,
                                profile_name:
                                    card.type === 'user'
                                        ? (card.profile_name ?? card.name).trim() || card.name
                                        : '',
                                personality: card.personality,
                                scenario: card.scenario,
                                mes_example: card.mes_example,
                                creator_notes: card.creator_notes,
                                system_prompt: card.system_prompt,
                                system_prompt_override_enabled: card.system_prompt_override_enabled,
                                post_history_instructions: card.post_history_instructions,
                            })
                            .where(eq(characters.id, cardID))
                        await tx
                            .delete(characterGreetings)
                            .where(eq(characterGreetings.character_id, cardID))
                        if (card.alternate_greetings.length > 0) {
                            await tx.insert(characterGreetings).values(
                                card.alternate_greetings.map((item) => ({
                                    character_id: cardID,
                                    greeting: item.greeting,
                                }))
                            )
                        }
                        if (card.tags) {
                            // create { tag: string }[]
                            const newTags = [
                                ...new Set(
                                    card.tags
                                        .filter((item) => item.tag_id === -1)
                                        .map((tag) => tag.tag.tag)
                                ),
                            ].map((tag) => ({ tag: tag }))

                            // New tags are marked with -1
                            const currentTagIDs = card.tags
                                .filter((item) => item.tag_id !== -1)
                                .map((item) => ({
                                    character_id: card.id,
                                    tag_id: item.tag.id,
                                }))
                            let newTagIDs: (typeof characterTags.$inferSelect)[] = []

                            if (newTags.length !== 0) {
                                await tx.insert(tags).values(newTags).onConflictDoNothing()
                                newTagIDs = (
                                    await tx.query.tags.findMany({
                                        where: inArray(
                                            tags.tag,
                                            newTags.map((item) => item.tag)
                                        ),
                                    })
                                ).map((item) => ({
                                    character_id: card.id,
                                    tag_id: item.id,
                                }))
                            }
                            const mergedTags = [...currentTagIDs, ...newTagIDs]
                            await tx
                                .delete(characterTags)
                                .where(eq(characterTags.character_id, cardID))
                            if (mergedTags.length !== 0)
                                await tx
                                    .insert(characterTags)
                                    .values(
                                        mergedTags.map((item) => ({
                                            ...item,
                                            character_id: cardID,
                                        }))
                                    )
                                    .onConflictDoNothing()

                            // delete orphaned tags
                            await tx
                                .delete(tags)
                                .where(
                                    notInArray(
                                        tags.id,
                                        database
                                            .select({ tag_id: characterTags.tag_id })
                                            .from(characterTags)
                                    )
                                )
                        }
                    })
                    return true
                } catch (e) {
                    Logger.warn(`${e}`)
                    return false
                }
            }

            export const addAltGreeting = async (charId: number, greeting: string = '') => {
                const [{ id }] = await database
                    .insert(characterGreetings)
                    .values({
                        character_id: charId,
                        greeting: greeting,
                    })
                    .returning({ id: characterGreetings.id })
                return id
            }

            export const deleteAltGreeting = async (altGreetingId: number) => {
                await database
                    .delete(characterGreetings)
                    .where(eq(characterGreetings.id, altGreetingId))
            }

            // TODO: Proper per field updates, though not that expensive
            export const updateCardField = async (
                field: keyof NonNullable<CharacterCardData>,
                data: any,
                charId: number
            ) => {
                if (field === 'alternate_greetings') {
                    // find greetings and update
                    Logger.warn('ALT GREETINGS MODIFICATION NOT IMPLEMENTED')
                    return
                }
                await database
                    .update(characters)
                    .set({ [field]: data })
                    .where(eq(characters.id, charId))
            }

            export const deleteCard = async (charID: number) => {
                const data = await database.query.characters.findFirst({
                    where: eq(characters.id, charID),
                    columns: { image_id: true, background_image: true },
                })
                if (!data) throw new Error('Character does not exist')
                const characterChats = await database.query.chats.findMany({
                    where: eq(chats.character_id, charID),
                    columns: { id: true },
                })
                const chatIds = characterChats.map((chat) => chat.id)
                const entries = chatIds.length
                    ? await database.query.chatEntries.findMany({
                          where: inArray(chatEntries.chat_id, chatIds),
                          columns: { id: true },
                      })
                    : []
                const entryIds = entries.map((entry) => entry.id)
                const attachments = entryIds.length
                    ? await database.query.chatAttachments.findMany({
                          where: inArray(chatAttachments.chat_entry_id, entryIds),
                          columns: { uri: true },
                      })
                    : []

                await database.delete(characters).where(eq(characters.id, charID))
                await Promise.all(attachments.map(({ uri }) => Promise.resolve(deleteFile(uri))))
                if (data.image_id) await deleteImage(data.image_id)
                if (data.background_image) await deleteImage(data.background_image)
                await database
                    .delete(tags)
                    .where(
                        notInArray(
                            tags.id,
                            database.select({ tag_id: characterTags.tag_id }).from(characterTags)
                        )
                    )
            }

            export const updateModified = async (charID: number) => {
                await database
                    .update(characters)
                    .set({ last_modified: Date.now() })
                    .where(eq(characters.id, charID))
            }

            export const createCharacter = async (
                card: CharacterCardV2,
                imageuri: string = '',
                type: 'user' | 'character' = 'character',
                profileName: string = '',
                metadata: CharacterCreateMetadata = {}
            ) => {
                const { data } = card
                const created = await database.transaction(async (tx) => {
                    try {
                        const {
                            character_book,
                            extensions: _extensions,
                            group_only_greetings: _groupOnlyGreetings,
                            alternate_greetings,
                            tags: cardTags,
                            ...cardData
                        } = data
                        const [{ id, image_id }] = await tx
                            .insert(characters)
                            .values({
                                type: type,
                                profile_name: type === 'user' ? profileName || cardData.name : '',
                                favorite: metadata.favorite ?? false,
                                ...cardData,
                            })
                            .returning({ id: characters.id, image_id: characters.image_id })

                        const greetingdata = alternate_greetings.map((item) => ({
                            character_id: id,
                            greeting: item,
                        }))
                        if (greetingdata.length > 0)
                            for (const greeting of greetingdata)
                                await tx.insert(characterGreetings).values(greeting)

                        if (cardTags.length !== 0) {
                            const tagsdata = cardTags.map((tag) => ({ tag: tag }))
                            for (const tag of tagsdata)
                                await tx.insert(tags).values(tag).onConflictDoNothing()

                            const tagids = (
                                await tx.query.tags.findMany({
                                    where: inArray(tags.tag, cardTags),
                                })
                            ).map((item) => ({
                                character_id: id,
                                tag_id: item.id,
                            }))
                            await tx.insert(characterTags).values(tagids).onConflictDoNothing()
                        }
                        return { id, image_id, character_book }
                    } catch (error) {
                        Logger.errorToast(`Rolling back due to error: ` + error)
                        tx.rollback()
                        return undefined
                    }
                })
                if (created?.image_id && imageuri) {
                    try {
                        await copyImage(imageuri, created.image_id)
                    } catch (error) {
                        await database.delete(characters).where(eq(characters.id, created.id))
                        throw error
                    }
                }
                return created
            }

            export const duplicateCard = async (charId: number) => {
                const card = await db.query.card(charId)

                if (!card) {
                    Logger.errorToast('Failed to copy card: Card does not exit')
                    return
                }
                const imageDir = getImageDir(card.image_id)
                const imageCacheDir = `${Paths.cache.uri}${card.image_id}`
                let cacheLoc = ''

                if (fileExists(imageDir)) {
                    cacheLoc = imageCacheDir
                    if (!(await copyFile({ from: imageDir, to: cacheLoc }))) {
                        throw new Error('Failed to stage character image')
                    }
                }

                const now = Date.now()
                card.last_modified = now
                card.image_id = now
                if (card.background_image) {
                    const backgroundId = Date.now() + 1
                    if (
                        !(await copyFile({
                            from: getImageDir(card.background_image),
                            to: getImageDir(backgroundId),
                        }))
                    ) {
                        if (cacheLoc) await deleteFile(cacheLoc)
                        throw new Error('Failed to copy character background')
                    }
                    card.background_image = backgroundId
                }
                const cv2 = convertDBDataToCV2(card)
                if (!cv2) {
                    Logger.errorToast('Failed to copy card')
                    return
                }
                try {
                    const created = await createCharacter(
                        cv2,
                        cacheLoc,
                        card.type,
                        card.profile_name ?? card.name
                    )
                    if (!created) throw new Error('Character database insert failed')
                    Logger.info(`Card cloned: ${card.name}`)
                } catch (error) {
                    if (card.background_image) await deleteImage(card.background_image)
                    throw error
                } finally {
                    if (cacheLoc) await deleteFile(cacheLoc)
                }
            }

            export const createCardFromDraft = async ({
                draft,
                alternateGreetings = [],
                sourceCharacterId,
                imageUri,
            }: {
                draft: CharacterDraft
                alternateGreetings?: string[]
                sourceCharacterId?: number
                imageUri?: string
            }) => {
                const normalized = normalizeCharacterDraft(draft)
                const sourceCard = sourceCharacterId
                    ? await db.query.card(sourceCharacterId)
                    : undefined
                let cacheLoc = ''

                if (sourceCard) {
                    const imageDir = getImageDir(sourceCard.image_id)
                    const imageCacheDir = `${Paths.cache.uri}${sourceCard.image_id}`
                    if (fileExists(imageDir)) {
                        cacheLoc = imageCacheDir
                        if (!(await copyFile({ from: imageDir, to: cacheLoc }))) {
                            throw new Error('Failed to stage source character image')
                        }
                    }
                }

                const cv2: CharacterCardV2 = {
                    spec: 'chara_card_v2',
                    spec_version: '2.0',
                    fav: false,
                    data: {
                        name: normalized.name.trim(),
                        description: normalized.description,
                        personality: normalized.personality,
                        scenario: normalized.scenario,
                        first_mes: normalized.first_mes,
                        mes_example: normalized.mes_example,
                        creator_notes: normalized.creator_notes,
                        system_prompt: normalized.system_prompt,
                        post_history_instructions: normalized.post_history_instructions,
                        alternate_greetings: alternateGreetings,
                        group_only_greetings: [],
                        tags: normalized.tags,
                        extensions: {},
                        creator: sourceCard?.creator ?? '',
                        character_version: sourceCard?.character_version ?? '',
                    },
                }

                let created: Awaited<ReturnType<typeof createCharacter>>
                try {
                    created = await createCharacter(cv2, imageUri ?? cacheLoc)
                } finally {
                    if (cacheLoc) await deleteFile(cacheLoc)
                }

                if (created?.id && sourceCard?.background_image) {
                    const backgroundId = Date.now()
                    const sourceBackground = getImageDir(sourceCard.background_image)
                    if (fileExists(sourceBackground)) {
                        try {
                            if (
                                !(await copyFile({
                                    from: sourceBackground,
                                    to: getImageDir(backgroundId),
                                }))
                            ) {
                                throw new Error('Failed to copy source character background')
                            }
                            await updateBackground(created.id, backgroundId)
                        } catch (error) {
                            await deleteImage(backgroundId)
                            await deleteCard(created.id)
                            throw error
                        }
                    }
                }

                return created
            }

            export const updateBackground = async (charId: number, imageURI: number) => {
                await database
                    .update(characters)
                    .set({ background_image: imageURI })
                    .where(eq(characters.id, charId))
            }

            export const deleteBackground = async (charId: number) => {
                await database
                    .update(characters)
                    .set({ background_image: null })
                    .where(eq(characters.id, charId))
            }
        }
    }

    export const importBackground = async (charId: number, oldBackground?: number | null) => {
        try {
            const result = await DocumentPicker.getDocumentAsync({
                copyToCacheDirectory: true,
                type: ['image/*', 'application/json'],
            })
            if (result.canceled) return
            const dir = result.assets[0].uri
            if (!dir) return
            const imageId = Date.now()
            await copyImage(dir, imageId)
            try {
                await db.mutate.updateBackground(charId, imageId)
            } catch (error) {
                await deleteImage(imageId)
                throw error
            }
            if (oldBackground) await deleteImage(oldBackground)
        } catch (e) {
            Logger.error(`Failed to import background`)
            Logger.error(`Error: ` + e)
        }
    }

    export const deleteBackground = async (charId: number, imageId: number) => {
        try {
            await db.mutate.deleteBackground(charId)
            await deleteImage(imageId)
            Logger.info(`Deleted image with id: ` + imageId)
        } catch (e) {
            Logger.errorToast(`Failed to delete background`)
            Logger.error(`Error: ` + e)
        }
    }

    export const deleteImage = async (imageID: number) => {
        await deleteFile(getImageDir(imageID))
    }

    export const copyImage = async (uri: string, imageID: number) => {
        if (uri.startsWith('content://')) {
            const content = await readBase64Async(uri)
            if (!content) throw new Error('Failed to read character image')
            await writeBase64File(getImageDir(imageID), content)
            return
        }
        const copied = await copyFile({ from: uri, to: getImageDir(imageID) })
        if (!copied) throw new Error('Failed to copy character image')
    }

    export const convertDBDataToCV2 = (data: NonNullable<CharacterCardData>): CharacterCardV2 => {
        return {
            spec: 'chara_card_v2',
            spec_version: '2.0',
            fav: data.favorite,
            data: {
                name: data.name,
                description: data.description,
                personality: data.personality,
                scenario: data.scenario,
                first_mes: data.first_mes,
                mes_example: data.mes_example,
                creator_notes: data.creator_notes,
                system_prompt: data.system_prompt,
                post_history_instructions: data.post_history_instructions,
                alternate_greetings: data.alternate_greetings.map((item) => item.greeting),
                group_only_greetings: [],
                tags: data.tags.map((item) => item.tag.tag),
                extensions: { fav: data.favorite },
                creator: data.creator,
                character_version: data.character_version,
            },
        }
    }

    type CharacterImportBehavior = {
        embeddedLorebook: 'prompt' | 'import'
        notifyErrors: boolean
        skipDuplicates: boolean
        extraTags?: string[]
        favorite?: boolean
    }

    type DuplicateCharacterImport = {
        duplicate: true
        id: number
    }

    const defaultImportBehavior: CharacterImportBehavior = {
        embeddedLorebook: 'prompt',
        notifyErrors: true,
        skipDuplicates: false,
    }

    const characterAlreadyExists = async (card: CharacterCardV2) => {
        const data = card.data
        return await database.query.characters.findFirst({
            columns: { id: true },
            where: and(
                eq(characters.type, 'character'),
                eq(characters.name, data.name),
                eq(characters.description, data.description),
                eq(characters.personality, data.personality),
                eq(characters.scenario, data.scenario),
                eq(characters.first_mes, data.first_mes),
                eq(characters.mes_example, data.mes_example),
                eq(characters.creator_notes, data.creator_notes),
                eq(characters.system_prompt, data.system_prompt),
                eq(characters.post_history_instructions, data.post_history_instructions),
                eq(characters.creator, data.creator),
                eq(characters.character_version, data.character_version)
            ),
        })
    }

    const applyCharacterImportMetadata = async (
        characterId: number,
        behavior: CharacterImportBehavior
    ) => {
        const importedTags = [
            ...new Set((behavior.extraTags ?? []).map((tag) => tag.trim())),
        ].filter(Boolean)
        await database.transaction(async (tx) => {
            if (behavior.favorite) {
                await tx
                    .update(characters)
                    .set({ favorite: true })
                    .where(eq(characters.id, characterId))
            }
            if (importedTags.length === 0) return
            await tx
                .insert(tags)
                .values(importedTags.map((tag) => ({ tag: tag })))
                .onConflictDoNothing()
            const importedTagIds = await tx.query.tags.findMany({
                where: inArray(tags.tag, importedTags),
                columns: { id: true },
            })
            if (importedTagIds.length > 0) {
                await tx
                    .insert(characterTags)
                    .values(
                        importedTagIds.map((tag) => ({
                            character_id: characterId,
                            tag_id: tag.id,
                        }))
                    )
                    .onConflictDoNothing()
            }
        })
    }

    export const createCharacterFromImage = async (
        uri: string,
        behavior: CharacterImportBehavior = defaultImportBehavior
    ) => {
        try {
            assertLocalImportFile(uri, 64 * 1024 * 1024)
            const file = await readBase64Async(uri)
            if (!file) {
                if (behavior.notifyErrors) {
                    Logger.errorToast(`Failed to create card - Image could not be retrieved`)
                }
                return
            }
            const card = JSON.parse(extractPngTextChunk(file))
            if (card === undefined) {
                if (behavior.notifyErrors) Logger.errorToast('No character was found.')
                return
            }

            return await createCharacterFromV2JSON(card, uri, behavior)
        } catch (e) {
            if (behavior.notifyErrors) Logger.errorToast('Failed to create character')
            Logger.error(`${e}`)
        }
    }

    const createCharacterFromV1JSON = async (
        data: any,
        uri: string | undefined = undefined,
        behavior: CharacterImportBehavior = defaultImportBehavior
    ) => {
        const result = characterCardV1Schema.safeParse(data)
        if (result.error) {
            if (behavior.notifyErrors) Logger.errorToast('Invalid Character Card')
            return
        }
        const converted = createBlankV2Card(result.data.name, result.data)
        converted.data.tags = [...new Set(behavior.extraTags ?? [])]
        const existing = behavior.skipDuplicates
            ? await characterAlreadyExists(converted)
            : undefined
        if (existing) {
            await applyCharacterImportMetadata(existing.id, behavior)
            Logger.info(`Skipping duplicate character: ${result.data.name}`)
            return { duplicate: true, id: existing.id } satisfies DuplicateCharacterImport
        }

        Logger.info(`Creating new character: ${result.data.name}`)
        return db.mutate.createCharacter(converted, uri, 'character', '', {
            favorite: behavior.favorite,
        })
    }

    const createCharacterFromV2JSON = async (
        data: any,
        uri: string | undefined = undefined,
        behavior: CharacterImportBehavior = defaultImportBehavior
    ) => {
        const result = characterCardV2Schema.safeParse(data)
        if (result.error) {
            if (behavior.notifyErrors) Logger.warnToast('V2 Parsing failed, falling back to V1')
            return await createCharacterFromV1JSON(data, uri, behavior)
        }

        const card = {
            ...result.data,
            data: {
                ...result.data.data,
                tags: [
                    ...new Set(
                        [...result.data.data.tags, ...(behavior.extraTags ?? [])]
                            .map((tag) => tag.trim())
                            .filter(Boolean)
                    ),
                ],
            },
        }
        const existing = behavior.skipDuplicates ? await characterAlreadyExists(card) : undefined
        if (existing) {
            await applyCharacterImportMetadata(existing.id, behavior)
            Logger.info(`Skipping duplicate character: ${card.data.name}`)
            return { duplicate: true, id: existing.id } satisfies DuplicateCharacterImport
        }

        const extensionFavorite = characterFavoriteSchema.parse(card.data.extensions.fav ?? false)
        Logger.info(`Creating new character: ${card.data.name}`)
        const created = await db.mutate.createCharacter(card, uri, 'character', '', {
            favorite: behavior.favorite ?? card.fav ?? extensionFavorite,
        })
        if (created?.id && card.data.character_book) {
            const lorebook = {
                book: card.data.character_book,
                characterId: created.id,
                characterName: card.data.name,
            }
            if (behavior.embeddedLorebook === 'import') {
                await Lorebooks.db.mutate.importCharacterBook(lorebook)
            } else {
                promptImportEmbeddedLorebook(lorebook)
            }
        }
        return created
    }

    type CharacterImportAsset = {
        name: string
        uri: string
        size?: number | null
        mimeType?: string | null
        extraTags?: string[]
        favorite?: boolean
    }

    const createImportSummary = (selected: number): CharacterImportSummary => ({
        selected: selected,
        imported: 0,
        skipped: 0,
        failed: 0,
        chatsImported: 0,
        chatsSkipped: 0,
        chatsFailed: 0,
        messagesImported: 0,
    })

    const importCharacterAssets = async (
        assets: CharacterImportAsset[],
        onProgress?: (progress: CharacterImportProgress) => void
    ) => {
        const summary = createImportSummary(assets.length)
        const characterIds = new Map<string, number>()

        onProgress?.({ current: 0, total: assets.length, name: '' })
        for (const [index, item] of assets.entries()) {
            onProgress?.({ current: index, total: assets.length, name: item.name })
            try {
                const maxBytes = item.name.toLocaleLowerCase().endsWith('.png')
                    ? 64 * 1024 * 1024
                    : undefined
                assertImportSize(item.size, maxBytes)
                assertLocalImportFile(item.uri, maxBytes)
                const behavior: CharacterImportBehavior = {
                    embeddedLorebook: 'import',
                    notifyErrors: false,
                    skipDuplicates: true,
                    extraTags: item.extraTags,
                    favorite: item.favorite,
                }
                const fileName = item.name.toLocaleLowerCase()
                const isPNG = item.mimeType?.includes('image/') || fileName.endsWith('.png')
                const isJSON =
                    item.mimeType?.includes('application/json') || fileName.endsWith('.json')
                let created
                if (isJSON) {
                    const data = await readImportText(item.uri)
                    created = await createCharacterFromV2JSON(JSON.parse(data), undefined, behavior)
                } else if (isPNG) {
                    created = await createCharacterFromImage(item.uri, behavior)
                } else {
                    throw new Error('Unsupported character file type')
                }

                if (created && 'duplicate' in created) summary.skipped++
                else if (created && 'id' in created) summary.imported++
                else summary.failed++
                if (created && 'id' in created) characterIds.set(item.name, created.id)
            } catch (e) {
                summary.failed++
                Logger.error(`Failed to create card from '${item.name}': ${e}`)
            }
            onProgress?.({
                current: index + 1,
                total: assets.length,
                name: item.name,
            })
        }
        return { summary, characterIds }
    }

    const importSillyTavernChat = async (
        characterId: number,
        file: File,
        characterName: string
    ) => {
        const chatName = file.name.replace(/\.jsonl$/i, '')
        const existing = await database.query.chats.findFirst({
            columns: { id: true },
            where: and(eq(chats.character_id, characterId), eq(chats.name, chatName)),
        })
        if (existing) return { skipped: true, messages: 0 }

        const fallbackDate = new Date(file.modificationTime ?? Date.now())
        const parsed = parseSillyTavernChat(
            await readImportText(file.uri, 16 * 1024 * 1024, 120_000),
            fallbackDate
        )
        await database.transaction(async (tx) => {
            const [{ id: chatId }] = await tx
                .insert(chats)
                .values({
                    character_id: characterId,
                    user_id: null,
                    create_date: parsed.createDate,
                    last_modified: parsed.lastModified,
                    name: chatName,
                })
                .returning({ id: chats.id })

            if (parsed.messages.length === 0) return
            const entries = await tx
                .insert(chatEntries)
                .values(
                    parsed.messages.map((message, index) => ({
                        chat_id: chatId,
                        is_user: message.isUser,
                        name: message.name || (message.isUser ? 'User' : characterName),
                        order: index,
                        swipe_id: message.swipeId,
                    }))
                )
                .returning({ id: chatEntries.id })

            const swipes = entries.flatMap((entry, messageIndex) => {
                const message = parsed.messages[messageIndex]
                return message.swipes.map((swipe) => ({
                    entry_id: entry.id,
                    swipe: swipe,
                    send_date: message.sendDate,
                    gen_started: message.genStarted,
                    gen_finished: message.genFinished,
                }))
            })
            for (let offset = 0; offset < swipes.length; offset += 400) {
                await tx.insert(chatSwipes).values(swipes.slice(offset, offset + 400))
            }
        })
        return { skipped: false, messages: parsed.messages.length }
    }

    const importSillyTavernChats = async (
        chatDirectory: Directory,
        characterIds: Map<string, number>,
        summary: CharacterImportSummary,
        onProgress?: (progress: CharacterImportProgress) => void
    ) => {
        const idsByStem = new Map<string, number>()
        for (const [filename, id] of characterIds) {
            idsByStem.set(filename.replace(/\.[^.]+$/, ''), id)
        }
        const cards = await database.query.characters.findMany({
            where: eq(characters.type, 'character'),
            columns: { id: true, name: true },
        })
        const idsByName = new Map<string, number[]>()
        for (const card of cards) {
            idsByName.set(card.name, [...(idsByName.get(card.name) ?? []), card.id])
        }

        const chatFiles: { characterId?: number; characterName: string; file: File }[] = []
        for (const entry of chatDirectory.list()) {
            if (!(entry instanceof Directory)) continue
            const nameIds = idsByName.get(entry.name) ?? []
            const characterId =
                idsByStem.get(entry.name) ?? (nameIds.length === 1 ? nameIds[0] : undefined)
            for (const file of entry.list()) {
                if (file instanceof File && file.name.toLocaleLowerCase().endsWith('.jsonl')) {
                    chatFiles.push({
                        characterId: characterId,
                        characterName: entry.name,
                        file: file,
                    })
                }
            }
        }

        onProgress?.({ current: 0, total: chatFiles.length, name: 'Preparing chats' })
        for (const [index, chat] of chatFiles.entries()) {
            onProgress?.({
                current: index,
                total: chatFiles.length,
                name: `Chat: ${chat.characterName} / ${chat.file.name}`,
            })
            if (!chat.characterId) {
                summary.chatsSkipped++
                continue
            }
            try {
                const result = await importSillyTavernChat(
                    chat.characterId,
                    chat.file,
                    chat.characterName
                )
                if (result.skipped) summary.chatsSkipped++
                else {
                    summary.chatsImported++
                    summary.messagesImported += result.messages
                }
            } catch (error) {
                summary.chatsFailed++
                Logger.error(
                    `Failed to import chat '${chat.characterName}/${chat.file.name}': ${error}`
                )
            }
            onProgress?.({
                current: index + 1,
                total: chatFiles.length,
                name: `Chat: ${chat.characterName} / ${chat.file.name}`,
            })
        }
    }

    export const importCharacter = async (
        onProgress?: (progress: CharacterImportProgress) => void
    ): Promise<CharacterImportSummary | undefined> => {
        const result = await DocumentPicker.getDocumentAsync({
            copyToCacheDirectory: true,
            type: ['image/*', 'application/json'],
            multiple: true,
        })
        if (result.canceled) return
        return (await importCharacterAssets(result.assets, onProgress)).summary
    }

    export const importCharacterDirectory = async (
        onProgress?: (progress: CharacterImportProgress) => void
    ): Promise<CharacterImportSummary | undefined> => {
        let directory: Directory
        try {
            directory = await Directory.pickDirectoryAsync()
        } catch {
            return
        }

        const rootEntries = directory.list()
        const characterDirectory =
            rootEntries.find(
                (entry): entry is Directory =>
                    entry instanceof Directory && entry.name === 'characters'
            ) ?? directory
        const settingsFile = rootEntries.find(
            (entry): entry is File => entry instanceof File && entry.name === 'settings.json'
        )
        const chatDirectory = rootEntries.find(
            (entry): entry is Directory => entry instanceof Directory && entry.name === 'chats'
        )
        let tagsByFilename = new Map<string, string[]>()
        if (settingsFile) {
            try {
                tagsByFilename = parseSillyTavernSettings(
                    await readImportText(settingsFile.uri, 64 * 1024 * 1024, 120_000)
                ).tagsByFilename
            } catch (error) {
                Logger.error(`Failed to read SillyTavern tag metadata: ${error}`)
            }
        }

        const assets = characterDirectory
            .list()
            .filter((item): item is File => item instanceof File)
            .filter((item) => /\.(?:png|json)$/i.test(item.name))
            .map((item) => ({
                name: item.name,
                uri: item.uri,
                size: item.size,
                extraTags: tagsByFilename.get(item.name),
            }))
        const result = await importCharacterAssets(assets, onProgress)
        if (chatDirectory) {
            await importSillyTavernChats(
                chatDirectory,
                result.characterIds,
                result.summary,
                onProgress
            )
        }
        return result.summary
    }

    export const importCharacterFromURL = async (input: string) => {
        try {
            const importUrl = await resolveCharacterImportUrl(input)
            Logger.info(`Importing character from URL: ${importUrl}`)

            return await fetchCharacterResource(
                importUrl,
                async (response) => {
                    if (!response.ok) throw new Error(`Download returned ${response.status}`)

                    const finalUrl = response.url || importUrl
                    const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
                    const isPng = responseLooksLikePNG(contentType, finalUrl)
                    const extension = isPng ? 'png' : 'json'
                    const cacheUri = `${Paths.cache.uri}character-import-${Date.now()}.${extension}`
                    try {
                        await writeResponseToFile(response, cacheUri)
                        const created = isPng
                            ? await createCharacterFromImage(cacheUri)
                            : await createCharacterFromV2JSON(
                                  JSON.parse(await readImportText(cacheUri))
                              )
                        if (!created || !('id' in created)) {
                            throw new Error('Character card was invalid')
                        }
                        Logger.infoToast('Imported character from URL')
                        return created.id
                    } finally {
                        await deleteFile(cacheUri)
                    }
                },
                { headers: characterUrlImportHeaders }
            )
        } catch (e) {
            Logger.errorToast('Failed to import character from URL')
            Logger.error(`URL import failed: ${e}`)
        }
    }

    export const exportCharacter = async (id: number) => {
        const dbcard = await db.query.card(id)
        if (!dbcard) {
            throw new Error('Character does not exist')
        }
        // name can be empty string, should at least have something
        const exportedFileName = dbcard.name.trim() || 'Character'
        const exportCard = convertDBDataToCV2(dbcard)
        const linkedBooks = await database.query.characterLorebooks.findMany({
            where: eq(characterLorebooks.character_id, id),
            with: { lorebook: { with: { entries: true } } },
        })
        const linkedBook = linkedBooks[0]?.lorebook
        if (linkedBook) {
            exportCard.data.character_book = characterBookSchema.parse({
                name: linkedBook.name,
                description: linkedBook.description,
                scan_depth: linkedBook.scanDepth,
                token_budget: linkedBook.tokenBudget,
                recursive_scanning: linkedBook.recursiveScanning,
                entries: linkedBook.entries.map((entry) => ({
                    keys: JSON.parse(entry.keys),
                    secondary_keys: JSON.parse(entry.secondary_keys),
                    content: entry.content,
                    enabled: entry.enable ?? true,
                    constant: entry.constant ?? false,
                    selective: entry.selective ?? false,
                    insertion_order: entry.insertion_order ?? 100,
                    position: entry.position,
                    case_sensitive: entry.case_sensitive,
                    match_whole_words: entry.match_whole_words,
                    priority: entry.priority,
                    extensions: { selectiveLogic: entry.selective_logic },
                })),
            })
        }
        const cardString = JSON.stringify(exportCard)

        const imagePath = getImageDir(dbcard.image_id)
        if (fileExists(imagePath)) {
            const fileData = await readBase64Async(imagePath)
            if (!fileData) throw new Error('Character image could not be read')
            const exportData = replacePngTextChunk(fileData, cardString)
            return await saveStringToDownload(exportData, exportedFileName + '.png', 'base64')
        }
        return await saveStringToDownload(cardString, exportedFileName + '.json', 'utf8')
    }

    export const getImageDir = (imageId: number) => {
        return `${Paths.document.uri}characters/${imageId}.png`
    }

    export const createDefaultCard = async () => {
        const filename = 'aibot'
        const pngName = filename + '.png'
        const cardDefaultDir = `${Paths.document.uri}appAssets/${pngName}`

        try {
            if (!fileExists(cardDefaultDir)) {
                Logger.info('Importing default card.')
                const [asset] = await Asset.loadAsync(require('./../../assets/models/aibot.raw'))
                if (asset.localUri) await copyFile({ from: asset.localUri, to: cardDefaultDir })
            }
            await createCharacterFromImage(cardDefaultDir)
        } catch (e) {
            Logger.errorToast('Failed to create default character')
            Logger.error('Error: ' + e)
        }
    }

    export const useCharacterUpdater = () => {
        const { id, updateCard } = useCharacterStore((state) => ({
            id: state.id,
            updateCard: state.updateCard,
        }))

        const { data } = useAsyncLiveQuery(
            `character:card:${id ?? -1}`,
            () => db.query.cardQuery(id ?? -1),
            ['characters', 'character_tags', 'tags', 'character_greetings'],
            undefined
        )

        useEffect(() => {
            if (id && id === data?.id) {
                if (data) updateCard(data)
            }
        }, [data, id, updateCard])
    }
}

const characterCardV1Schema = z.object({
    name: z.string(),
    description: z.string(),
    personality: z.string().catch(''),
    scenario: z.string().catch(''),
    first_mes: z.string().catch(''),
    mes_example: z.string().catch(''),
})

const characterFavoriteSchema = z
    .union([z.boolean(), z.string(), z.number()])
    .transform((value) => value === true || value === 1 || value === 'true')
    .catch(false)

const characterCardV2DataSchema = z.object({
    name: z.string(),
    description: z.string().catch(''),
    personality: z.string().catch(''),
    scenario: z.string().catch(''),
    first_mes: z.string().catch(''),
    mes_example: z.string().catch(''),

    creator_notes: z.string().catch(''),
    system_prompt: z.string().catch(''),
    post_history_instructions: z.string().catch(''),
    creator: z.string().catch(''),
    character_version: z.string().catch(''),
    alternate_greetings: z.string().array().catch([]),
    group_only_greetings: z.string().array().catch([]),
    tags: z.string().array().catch([]),
    extensions: z.record(z.unknown()).catch({}),
    character_book: characterBookSchema.optional(),
})

const characterCardV2Schema = z.object({
    spec: z.enum(['chara_card_v2', 'chara_card_v3']),
    spec_version: z.string(),
    fav: characterFavoriteSchema.optional().default(false),
    data: characterCardV2DataSchema,
})

// placeholder types
// type CharaterCardV1 = z.infer<typeof characterCardV1Schema>
// type CharacterCardV2Data = z.infer<typeof characterCardV2DataSchema>

type CharacterCardV2 = z.infer<typeof characterCardV2Schema>

const promptImportEmbeddedLorebook = ({
    book,
    characterId,
    characterName,
}: {
    book: NonNullable<CharacterCardV2['data']['character_book']>
    characterId: number
    characterName: string
}) => {
    const bookName = book.name?.trim() || `${characterName}'s Lorebook`
    Alert.alert({
        title: 'Embedded Lorebook Found',
        description: `Do you want to add '${bookName}' to the list of lorebooks and link it to '${characterName}'?`,
        buttons: [
            { label: 'No' },
            {
                label: 'Add Lorebook',
                onPress: async () => {
                    const imported = await Lorebooks.db.mutate.importCharacterBook({
                        book,
                        characterId,
                        characterName,
                    })
                    if (!imported) return
                    Logger.infoToast(
                        `${imported.replaced ? 'Updated' : 'Imported'} '${imported.name}' (${imported.entryCount} entries)`
                    )
                },
            },
        ],
    })
}

const createBlankV2Card = (
    name: string,
    options: {
        description: string
        personality: string
        scenario: string
        first_mes: string
        mes_example: string
    } = { description: '', personality: '', scenario: '', first_mes: '', mes_example: '' }
): CharacterCardV2 => {
    return {
        spec: 'chara_card_v2',
        spec_version: '2.0',
        fav: false,
        data: {
            name: name,
            description: options.description,
            personality: options.personality,
            scenario: options.scenario,
            first_mes: options.first_mes,
            mes_example: options.mes_example,

            // New fields start here
            creator_notes: '',
            system_prompt: '',
            post_history_instructions: '',
            alternate_greetings: [],
            group_only_greetings: [],

            // May 8th additions
            tags: [],
            extensions: {},
            creator: '',
            character_version: '',
        },
    }
}

type Macro = {
    macro: string
    value: string
}

export const replaceMacros = (text: string) => {
    if (text === undefined) return ''
    let newText: string = text
    const charName = Characters.useCharacterStore.getState().card?.name ?? ''
    const userName = Characters.useUserStore.getState().card?.name ?? ''
    const rules: Macro[] = [
        { macro: '{{user}}', value: userName },
        { macro: '{{char}}', value: charName },
    ]
    newText = replaceMacroBase(newText, { extraMacros: rules })
    return newText
}
