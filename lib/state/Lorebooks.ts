import { and, asc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { db as database, readDb } from '@db'
import { Storage } from '@lib/enums/Storage'
import { createMMKVStorage } from '@lib/storage/MMKV'
import { characterLorebooks, chatLorebooks, lorebookEntries, lorebooks } from 'db/schema'

import type { ChatEntry } from './Chat'
import { Logger } from './Logger'

const nullableBooleanSchema = z.boolean().nullish()
const nullableNumberSchema = z.preprocess(
    (value) => (value === null || value === '' ? undefined : value),
    z.coerce.number().optional()
)
const stringArraySchema = z.preprocess((value) => {
    if (Array.isArray(value)) {
        return value.filter((item): item is string => typeof item === 'string')
    }
    if (typeof value === 'string' && value.trim()) return [value]
    return []
}, z.string().array())

const characterBookEntryExtensionsSchema = z
    .object({
        case_sensitive: nullableBooleanSchema,
        match_whole_words: nullableBooleanSchema,
        priority: nullableNumberSchema,
        position: nullableNumberSchema,
        selectiveLogic: nullableNumberSchema,
    })
    .passthrough()
    .nullish()

const normalizeCharacterBookEntry = (value: unknown) => {
    if (!value || typeof value !== 'object' || Array.isArray(value)) return value

    const entry = value as Record<string, unknown>
    return {
        ...entry,
        keys: entry.keys ?? entry.key,
        secondary_keys: entry.secondary_keys ?? entry.keysecondary,
        content: entry.content ?? entry.entry,
        enabled:
            typeof entry.enabled === 'boolean'
                ? entry.enabled
                : typeof entry.disable === 'boolean'
                  ? !entry.disable
                  : entry.enabled,
    }
}

export const characterBookEntrySchema = z.preprocess(
    normalizeCharacterBookEntry,
    z
        .object({
            keys: stringArraySchema,
            secondary_keys: stringArraySchema,
            content: z.string().catch(''),
            enabled: z.boolean().catch(true),
            constant: z.boolean().catch(false),
            selective: z.boolean().catch(false),
            insertion_order: z.coerce.number().catch(100),
            position: z.union([z.string(), z.number()]).optional(),
            case_sensitive: nullableBooleanSchema,
            match_whole_words: nullableBooleanSchema,
            name: z.string().optional(),
            comment: z.string().optional(),
            priority: nullableNumberSchema,
            extensions: characterBookEntryExtensionsSchema,
        })
        .passthrough()
)

const characterBookEntriesSchema = z
    .unknown()
    .array()
    .catch([])
    .transform((entries) =>
        entries.flatMap((entry) => {
            const parsed = characterBookEntrySchema.safeParse(entry)
            if (parsed.success) return [parsed.data]
            Logger.warn(`Skipped invalid lorebook entry: ${parsed.error.message}`)
            return []
        })
    )

export const characterBookSchema = z
    .object({
        name: z.string().optional(),
        description: z.string().catch(''),
        scan_depth: nullableNumberSchema,
        token_budget: nullableNumberSchema,
        recursive_scanning: z.boolean().catch(false),
        entries: characterBookEntriesSchema,
    })
    .passthrough()

export type CharacterBook = z.infer<typeof characterBookSchema>

type ActiveLorebookEntry = {
    bookId: number
    entryId: number
    bookName: string
    keys: string[]
    secondaryKeys: string[]
    content: string
    constant: boolean
    selective: boolean
    selectiveLogic: number
    scanDepth?: number | null
    tokenBudget?: number | null
    recursiveScanning: boolean
    insertionOrder: number
    position: number
    priority: number
    caseSensitive?: boolean | null
    matchWholeWords?: boolean | null
}

type LorebookSettings = {
    scanDepth: number
    minActivations: number
    minActivationsDepthMax: number
    contextBudgetPercent: number
    budgetCap: number
    includeNames: boolean
    recursiveScanning: boolean
    caseSensitive: boolean
    matchWholeWords: boolean
    maxRecursionSteps: number
}

type LorebookSettingsState = LorebookSettings & {
    updateSettings: (settings: Partial<LorebookSettings>) => void
}

const defaultSettings: LorebookSettings = {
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
}

const getCharacterBookName = (book: CharacterBook, characterName: string) => {
    return book.name?.trim() || `${characterName}'s Lorebook`
}

const getEntryName = (entry: CharacterBook['entries'][number], index: number) => {
    return (
        entry.name?.trim() || entry.comment?.trim() || entry.keys[0]?.trim() || `Entry ${index + 1}`
    )
}

const getImportedLorebookPosition = (entry: CharacterBook['entries'][number]) => {
    const position = entry.extensions?.position ?? entry.position
    if (position === 0 || position === 'before_char') return 0
    return 1
}

const parseKeys = (data: string) => {
    try {
        const keys = JSON.parse(data)
        if (Array.isArray(keys))
            return keys.filter((item): item is string => typeof item === 'string')
    } catch {}
    return data
        .split(',')
        .map((item) => item.trim())
        .filter(Boolean)
}

const getSwipeText = (entry: ChatEntry, includeNames: boolean) => {
    const text = entry.swipes[entry.swipe_id]?.swipe ?? ''
    if (!includeNames) return text
    return `${entry.name}: ${text}`
}

const escapeRegExp = (value: string) => {
    return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

const matchesKey = (
    text: string,
    key: string,
    { caseSensitive, matchWholeWords }: { caseSensitive: boolean; matchWholeWords: boolean }
) => {
    if (!key.trim()) return false
    const haystack = caseSensitive ? text : text.toLocaleLowerCase()
    const needle = caseSensitive ? key : key.toLocaleLowerCase()

    if (matchWholeWords) {
        if (needle.split(/\s+/).length > 1) return haystack.includes(needle)
        return new RegExp(`(^|\\W)${escapeRegExp(needle)}(?=\\W|$)`).test(haystack)
    }

    return haystack.includes(needle)
}

const getScanText = (messages: ChatEntry[], depth: number, includeNames: boolean) => {
    const scanDepth = Math.min(messages.length, Math.max(1, Math.floor(depth)))
    return messages
        .slice(Math.max(0, messages.length - scanDepth))
        .map((entry) => getSwipeText(entry, includeNames))
        .join('\n')
}

const shouldActivateEntry = (
    entry: ActiveLorebookEntry,
    textToScan: string,
    settings: LorebookSettings
) => {
    if (entry.constant) return true

    const caseSensitive = entry.caseSensitive ?? settings.caseSensitive
    const matchWholeWords = entry.matchWholeWords ?? settings.matchWholeWords
    const primaryMatch = entry.keys.some((key) =>
        matchesKey(textToScan, key, {
            caseSensitive: caseSensitive,
            matchWholeWords: matchWholeWords,
        })
    )
    if (!primaryMatch) return false
    if (!entry.selective || entry.secondaryKeys.length === 0) return true

    const secondaryMatches = entry.secondaryKeys.map((key) =>
        matchesKey(textToScan, key, {
            caseSensitive: caseSensitive,
            matchWholeWords: matchWholeWords,
        })
    )

    switch (entry.selectiveLogic) {
        case 1:
            return !secondaryMatches.every(Boolean)
        case 2:
            return !secondaryMatches.some(Boolean)
        case 3:
            return secondaryMatches.every(Boolean)
        case 0:
        default:
            return secondaryMatches.some(Boolean)
    }
}

const getEntryScanDepth = (
    entry: ActiveLorebookEntry,
    settings: LorebookSettings,
    currentDepth: number,
    messageCount: number
) => {
    const entryDepth = entry.scanDepth ?? settings.scanDepth
    const requestedDepth =
        currentDepth > settings.scanDepth ? Math.max(entryDepth, currentDepth) : entryDepth
    return Math.min(messageCount, Math.max(1, Math.floor(requestedDepth)))
}

const getEntryId = (entry: ActiveLorebookEntry) => `${entry.bookId}:${entry.entryId}`

const getActiveEntries = (
    entries: ActiveLorebookEntry[],
    messages: ChatEntry[],
    settings: LorebookSettings
) => {
    const messageCount = messages.length
    const baseDepth = Math.min(messageCount, Math.max(1, Math.floor(settings.scanDepth)))
    const requestedMaxDepth =
        settings.minActivations > 0 && settings.minActivationsDepthMax > 0
            ? settings.minActivationsDepthMax
            : settings.minActivations > 0
              ? messageCount
              : baseDepth
    const maxDepth = Math.min(messageCount, Math.max(baseDepth, Math.floor(requestedMaxDepth)))
    const scanTextByDepth = new Map<number, string>()
    const scanText = (depth: number) => {
        let text = scanTextByDepth.get(depth)
        if (text === undefined) {
            text = getScanText(messages, depth, settings.includeNames)
            scanTextByDepth.set(depth, text)
        }
        return text
    }
    let activeEntries: ActiveLorebookEntry[] = []

    for (let depth = baseDepth; depth <= maxDepth; depth++) {
        activeEntries = entries.filter((entry) =>
            shouldActivateEntry(
                entry,
                scanText(getEntryScanDepth(entry, settings, depth, messageCount)),
                settings
            )
        )
        if (activeEntries.length >= settings.minActivations) break
    }

    const recursiveEntries = entries.filter(
        (entry) => settings.recursiveScanning || entry.recursiveScanning
    )
    if (recursiveEntries.length === 0) return activeEntries

    const configuredMaxSteps =
        settings.maxRecursionSteps > 0 ? Math.floor(settings.maxRecursionSteps) : entries.length
    const maxSteps = Math.min(entries.length, configuredMaxSteps)
    const activeIds = new Set(activeEntries.map(getEntryId))
    let recursiveText = activeEntries.map((entry) => entry.content).join('\n')

    for (let step = 0; step < maxSteps; step++) {
        const newEntries = recursiveEntries.filter((entry) => {
            if (activeIds.has(getEntryId(entry))) return false
            const historyText = scanText(
                getEntryScanDepth(entry, settings, baseDepth, messageCount)
            )
            return shouldActivateEntry(entry, `${historyText}\n${recursiveText}`, settings)
        })
        if (newEntries.length === 0) break
        newEntries.forEach((entry) => activeIds.add(getEntryId(entry)))
        activeEntries = [...activeEntries, ...newEntries]
        recursiveText += `${recursiveText ? '\n' : ''}${newEntries
            .map((entry) => entry.content)
            .join('\n')}`
    }

    return activeEntries
}

const getEntryBudget = (maxLength: number, settings: LorebookSettings) => {
    const percentBudget = Math.max(1, Math.round(maxLength * (settings.contextBudgetPercent / 100)))
    if (settings.budgetCap > 0) return Math.min(percentBudget, settings.budgetCap)
    return percentBudget
}

export namespace Lorebooks {
    export const useSettingsStore = create<LorebookSettingsState>()(
        persist(
            (set) => ({
                ...defaultSettings,
                updateSettings: (settings) => set(settings),
            }),
            {
                name: Storage.LorebookSettings,
                storage: createMMKVStorage(),
                version: 1,
            }
        )
    )

    export namespace db {
        export namespace query {
            export const list = () => {
                return database.query.lorebooks.findMany({
                    orderBy: [asc(lorebooks.name)],
                    with: {
                        entries: true,
                        lorebooks: {
                            with: {
                                character: true,
                            },
                        },
                        chatLorebooks: true,
                    },
                })
            }

            // List screens only need counts and link names. Entry text loads on demand.
            export const summaryList = () => {
                return readDb.query.lorebooks.findMany({
                    orderBy: [asc(lorebooks.name)],
                    extras: {
                        entryCount:
                            sql<number>`(select count(*) from lorebook_entries lorebook_entry where lorebook_entry.lorebook_id = "lorebooks"."id")`.as(
                                'entry_count'
                            ),
                    },
                    with: {
                        lorebooks: {
                            columns: { character_id: true },
                            with: { character: { columns: { id: true, name: true } } },
                        },
                    },
                })
            }

            export const entries = (lorebookId: number) => {
                return readDb.query.lorebookEntries.findMany({
                    where: eq(lorebookEntries.lorebook_id, lorebookId),
                    orderBy: [asc(lorebookEntries.id)],
                })
            }

            export const chatLinkedIds = async (chatId?: number) => {
                if (!chatId) return []
                const links = await database.query.chatLorebooks.findMany({
                    where: eq(chatLorebooks.chat_id, chatId),
                    columns: {
                        lorebook_id: true,
                    },
                })
                return links.flatMap((link) =>
                    typeof link.lorebook_id === 'number' ? [link.lorebook_id] : []
                )
            }

            export const characterEntries = async (characterId?: number) => {
                if (!characterId) return []

                const linkedBooks = await database.query.characterLorebooks.findMany({
                    where: eq(characterLorebooks.character_id, characterId),
                    with: {
                        lorebook: {
                            with: {
                                entries: true,
                            },
                        },
                    },
                })

                return linkedBooks
                    .flatMap((link) => {
                        const book = link.lorebook
                        if (!book) return []
                        return book.entries
                            .filter((entry) => entry.enable !== false)
                            .map(
                                (entry): ActiveLorebookEntry => ({
                                    bookId: book.id,
                                    entryId: entry.id,
                                    bookName: book.name,
                                    keys: parseKeys(entry.keys),
                                    secondaryKeys: parseKeys(entry.secondary_keys),
                                    content: entry.content,
                                    constant: entry.constant ?? false,
                                    selective: entry.selective ?? false,
                                    selectiveLogic: entry.selective_logic ?? 0,
                                    scanDepth: book.scanDepth,
                                    tokenBudget: book.tokenBudget,
                                    recursiveScanning: book.recursiveScanning ?? false,
                                    insertionOrder: entry.insertion_order ?? 100,
                                    position: entry.position,
                                    priority: entry.priority ?? 100,
                                    caseSensitive: entry.case_sensitive,
                                    matchWholeWords: entry.match_whole_words,
                                })
                            )
                    })
                    .filter(
                        (entry) => entry.content.trim() && (entry.constant || entry.keys.length > 0)
                    )
                    .sort(
                        (a, b) =>
                            b.priority - a.priority ||
                            b.insertionOrder - a.insertionOrder ||
                            a.bookName.localeCompare(b.bookName)
                    )
            }

            export const chatEntries = async (chatId?: number) => {
                if (!chatId) return []

                const linkedBooks = await database.query.chatLorebooks.findMany({
                    where: eq(chatLorebooks.chat_id, chatId),
                    with: {
                        lorebook: {
                            with: {
                                entries: true,
                            },
                        },
                    },
                })

                return linkedBooks
                    .flatMap((link) => {
                        const book = link.lorebook
                        if (!book) return []
                        return book.entries
                            .filter((entry) => entry.enable !== false)
                            .map(
                                (entry): ActiveLorebookEntry => ({
                                    bookId: book.id,
                                    entryId: entry.id,
                                    bookName: book.name,
                                    keys: parseKeys(entry.keys),
                                    secondaryKeys: parseKeys(entry.secondary_keys),
                                    content: entry.content,
                                    constant: entry.constant ?? false,
                                    selective: entry.selective ?? false,
                                    selectiveLogic: entry.selective_logic ?? 0,
                                    scanDepth: book.scanDepth,
                                    tokenBudget: book.tokenBudget,
                                    recursiveScanning: book.recursiveScanning ?? false,
                                    insertionOrder: entry.insertion_order ?? 100,
                                    position: entry.position,
                                    priority: entry.priority ?? 100,
                                    caseSensitive: entry.case_sensitive,
                                    matchWholeWords: entry.match_whole_words,
                                })
                            )
                    })
                    .filter(
                        (entry) => entry.content.trim() && (entry.constant || entry.keys.length > 0)
                    )
                    .sort(
                        (a, b) =>
                            b.priority - a.priority ||
                            b.insertionOrder - a.insertionOrder ||
                            a.bookName.localeCompare(b.bookName)
                    )
            }
        }

        export namespace mutate {
            export const linkToCharacter = async ({
                characterId,
                lorebookId,
            }: {
                characterId: number
                lorebookId: number
            }) => {
                await database
                    .insert(characterLorebooks)
                    .values({
                        character_id: characterId,
                        lorebook_id: lorebookId,
                    })
                    .onConflictDoNothing()
            }

            export const unlinkFromCharacter = async ({
                characterId,
                lorebookId,
            }: {
                characterId: number
                lorebookId: number
            }) => {
                await database
                    .delete(characterLorebooks)
                    .where(
                        and(
                            eq(characterLorebooks.character_id, characterId),
                            eq(characterLorebooks.lorebook_id, lorebookId)
                        )
                    )
            }

            export const linkToChat = async ({
                chatId,
                lorebookId,
            }: {
                chatId: number
                lorebookId: number
            }) => {
                await database
                    .insert(chatLorebooks)
                    .values({
                        chat_id: chatId,
                        lorebook_id: lorebookId,
                    })
                    .onConflictDoNothing()
            }

            export const unlinkFromChat = async ({
                chatId,
                lorebookId,
            }: {
                chatId: number
                lorebookId: number
            }) => {
                await database
                    .delete(chatLorebooks)
                    .where(
                        and(
                            eq(chatLorebooks.chat_id, chatId),
                            eq(chatLorebooks.lorebook_id, lorebookId)
                        )
                    )
            }

            export const deleteById = async (id: number) => {
                await database.transaction(async (tx) => {
                    await tx
                        .delete(characterLorebooks)
                        .where(eq(characterLorebooks.lorebook_id, id))
                    await tx.delete(chatLorebooks).where(eq(chatLorebooks.lorebook_id, id))
                    await tx.delete(lorebookEntries).where(eq(lorebookEntries.lorebook_id, id))
                    await tx.delete(lorebooks).where(eq(lorebooks.id, id))
                })
            }

            export const importCharacterBook = async ({
                book,
                characterId,
                characterName,
            }: {
                book: CharacterBook
                characterId: number
                characterName: string
            }) => {
                const requestedBookName = getCharacterBookName(book, characterName)

                return await database.transaction(async (tx) => {
                    // Names are not unique in the schema. Never treat a matching name as ownership:
                    // replacing it could destroy a lorebook belonging to another character/chat.
                    let bookName = requestedBookName
                    let suffix = 2
                    while (
                        await tx.query.lorebooks.findFirst({
                            where: eq(lorebooks.name, bookName),
                            columns: { id: true },
                        })
                    ) {
                        bookName = `${requestedBookName} (${suffix++})`
                    }

                    const [inserted] = await tx
                        .insert(lorebooks)
                        .values({
                            name: bookName,
                            description: book.description,
                            scanDepth: book.scan_depth,
                            tokenBudget: book.token_budget,
                            recursiveScanning: book.recursive_scanning,
                        })
                        .returning({ id: lorebooks.id })
                    const lorebookId = inserted?.id

                    if (!lorebookId) {
                        Logger.errorToast(`Failed to import lorebook '${bookName}'`)
                        tx.rollback()
                        return
                    }

                    const entries = book.entries.map((entry, index) => ({
                        lorebook_id: lorebookId,
                        keys: JSON.stringify(entry.keys),
                        secondary_keys: JSON.stringify(entry.secondary_keys),
                        content: entry.content,
                        enable: entry.enabled,
                        constant: entry.constant,
                        selective: entry.selective,
                        selective_logic: entry.extensions?.selectiveLogic ?? 0,
                        insertion_order: entry.insertion_order,
                        position: getImportedLorebookPosition(entry),
                        case_sensitive:
                            entry.case_sensitive ?? entry.extensions?.case_sensitive ?? null,
                        match_whole_words:
                            entry.match_whole_words ?? entry.extensions?.match_whole_words ?? null,
                        name: getEntryName(entry, index),
                        priority: entry.priority ?? entry.extensions?.priority ?? 100,
                    }))

                    if (entries.length > 0) {
                        await tx.insert(lorebookEntries).values(entries)
                    }

                    await tx
                        .insert(characterLorebooks)
                        .values({
                            character_id: characterId,
                            lorebook_id: lorebookId,
                        })
                        .onConflictDoNothing()

                    return {
                        id: lorebookId,
                        name: bookName,
                        entryCount: entries.length,
                        replaced: false,
                    }
                })
            }
        }
    }

    export const buildCharacterLorebookPrompt = async ({
        characterId,
        chatId,
        messages,
        tokenizer,
        maxLength,
    }: {
        characterId?: number
        chatId?: number
        messages: ChatEntry[]
        tokenizer: (data: string, media_paths?: string[]) => Promise<number> | number
        maxLength: number
    }) => {
        const settings = useSettingsStore.getState()
        const characterEntries = await db.query.characterEntries(characterId)
        const chatEntries = await db.query.chatEntries(chatId)
        const seenEntries = new Set<string>()
        const entries = [...characterEntries, ...chatEntries].filter((entry) => {
            const id = getEntryId(entry)
            if (seenEntries.has(id)) return false
            seenEntries.add(id)
            return true
        })
        if (entries.length === 0) {
            Logger.info('Lorebook scan: 0 linked entries')
            return {
                text: '',
                rawText: '',
                beforeText: '',
                afterText: '',
                length: 0,
                count: 0,
            }
        }

        const activeEntries = getActiveEntries(entries, messages, settings)
        if (activeEntries.length === 0) {
            Logger.info(`Lorebook scan: ${entries.length} linked, 0 active`)
            return {
                text: '',
                rawText: '',
                beforeText: '',
                afterText: '',
                length: 0,
                count: 0,
            }
        }

        const budget = getEntryBudget(maxLength, settings)
        const wrapperText = '\n[Lorebook]\n[/Lorebook]\n'
        const wrapperLength = await Promise.resolve(tokenizer(wrapperText))
        const selected: ActiveLorebookEntry[] = []
        const bookLengths = new Map<number, number>()
        const tokenCounts = new Map<string, Promise<number>>()
        const countTokens = (text: string) => {
            let count = tokenCounts.get(text)
            if (!count) {
                // Calling tokenizer happens in entry order; awaiting as a batch avoids serial I/O.
                count = Promise.resolve(tokenizer(text))
                tokenCounts.set(text, count)
            }
            return count
        }
        const activeLengths = await Promise.all(
            activeEntries.map((entry) => countTokens(entry.content))
        )
        let length = wrapperLength

        activeEntries.forEach((entry, index) => {
            const entryLength = activeLengths[index]
            const bookLength = bookLengths.get(entry.bookId) ?? 0
            const bookBudget = entry.tokenBudget
            if (length + entryLength > budget) return
            if (bookBudget != null && bookBudget > 0 && bookLength + entryLength > bookBudget)
                return
            selected.push(entry)
            length += entryLength
            bookLengths.set(entry.bookId, bookLength + entryLength)
        })

        if (selected.length === 0) {
            Logger.info(
                `Lorebook scan: ${entries.length} linked, ${activeEntries.length} active, 0 selected`
            )
            return {
                text: '',
                rawText: '',
                beforeText: '',
                afterText: '',
                length: 0,
                count: 0,
            }
        }

        const beforeText = selected
            .filter((entry) => entry.position !== 1)
            .map((entry) => entry.content)
            .join('\n')
        const afterText = selected
            .filter((entry) => entry.position === 1)
            .map((entry) => entry.content)
            .join('\n')
        const rawText = selected.map((entry) => entry.content).join('\n')
        const text = `\n[Lorebook]\n${rawText}\n[/Lorebook]\n`
        Logger.info(
            `Lorebook scan: ${entries.length} linked, ${activeEntries.length} active, ${selected.length} selected`
        )
        return {
            text: text,
            rawText: rawText,
            beforeText: beforeText,
            afterText: afterText,
            length: length,
            count: selected.length,
        }
    }
}
