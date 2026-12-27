import { AppSettings } from '@lib/constants/GlobalValues'
import { protectRoleplayMacros, restoreRoleplayMacros } from '@lib/engine/CharacterTaskChat'
import { buildThinkRules } from '@lib/markdown/ThinkTags'
import { AuthorNotes } from '@lib/state/AuthorNotes'
import { CharacterCardData, CharacterTokenCache } from '@lib/state/Characters'
import { ChatEntry } from '@lib/state/Chat'
import { defaultSystemPromptFormat, InstructTokenCache, InstructType } from '@lib/state/Instructs'
import { Logger } from '@lib/state/Logger'
import { Lorebooks } from '@lib/state/Lorebooks'
import { replaceMacros } from '@lib/state/Macros'
import { applySummaries, recordContextUsage, Summaries } from '@lib/state/Summaries'
import { mmkv } from '@lib/storage/MMKV'
import { readBase64Async } from '@lib/utils/File'
import { Macro } from '@lib/utils/Macros'

import { APIConfiguration, APIValues, SillyTavernGenerationType } from './APIBuilder.types'
import { insertAtDepth } from './InsertAtDepth'
import { buildSillyTavernChatCompletionContext } from './SillyTavernPromptBuilder'

export type MessageLoader = {
    retrieve: (limit: number, offset: number) => Promise<ChatEntry[]>
    initialLimit: number
    initialOffset: number
}

export type StandaloneTaskContext = {
    systemPrompt: string
    excludedSillyTavernPromptIdentifiers?: string[]
    preserveRoleplayMacros?: boolean
}

export type TokenCache = {
    userCache: CharacterTokenCache
    characterCache: CharacterTokenCache
    instructCache: InstructTokenCache
}

export interface ContextBuilderParams {
    apiConfig: APIConfiguration
    apiValues: APIValues
    messages: ChatEntry[]
    character: CharacterCardData
    instruct: InstructType
    user: CharacterCardData
    tokenizer: (data: string, media_paths?: string[]) => Promise<number> | number
    chatTokenizer: (entry: ChatEntry, index: number) => Promise<number>
    maxLength: number
    cache: TokenCache
    chatId?: number
    includeLorebooks?: boolean
    bypassContextLength?: boolean
    messageLoader?: MessageLoader
    standaloneTask?: StandaloneTaskContext
    sillyTavernGenerationType?: SillyTavernGenerationType
    // Set by buildContext when the chat uses summaries.
    summaryText?: string
}

type ContentTypes =
    | { type: 'input_text' | 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string } }
    | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
    | { type: 'input_audio'; input_audio: { data: string; format: string } }

export type Message = { role: string; [x: string]: ContentTypes[] | string }

// Swaps summarized messages for their summary. chatTokenizer indexes into the full
// list, so it is remapped to the original positions.
const withSummaries = async (params: ContextBuilderParams): Promise<ContextBuilderParams> => {
    if (!params.chatId || params.standaloneTask) return params
    const flags = await Summaries.db.query.chatFlags(params.chatId)
    if (!flags.use_summaries) return params
    const summaries = await Summaries.db.query.list(params.chatId)
    const applied = applySummaries(params.messages, summaries)
    if (!applied.count) return params
    const originalIndex = new Map(params.messages.map((message, index) => [message, index]))
    Logger.info(`Summaries applied: ${applied.count}`)
    return {
        ...params,
        messages: applied.messages,
        summaryText: applied.summaryText,
        chatTokenizer: (entry, index) =>
            params.chatTokenizer(entry, originalIndex.get(entry) ?? index),
    }
}

export const buildContext = async (rawParams: ContextBuilderParams) => {
    const params = await withSummaries(rawParams)
    if (params.apiConfig.request.completionType.type === 'chatCompletions') {
        return await buildChatCompletionContext(params)
    } else {
        if (params.instruct.format_mode === 'sillytavern_openai') {
            Logger.warn(
                'SillyTavern OpenAI prompt presets are only supported for chat-completion APIs. Falling back to legacy text-completion prompt builder.'
            )
        }
        return await buildTextCompletionContext(params)
    }
}

/**
 * TODO:
 * Context Builder is not a pure function:
 * - Macros rely on macro state
 */

export const buildChatCompletionContext = async ({
    apiConfig,
    apiValues,
    messages,
    character,
    user,
    cache,
    instruct,
    tokenizer,
    chatTokenizer,
    maxLength,
    chatId,
    includeLorebooks = true,
    bypassContextLength,
    messageLoader,
    standaloneTask,
    sillyTavernGenerationType,
    summaryText,
}: ContextBuilderParams) => {
    const delta = performance.now()

    if (apiConfig.request.completionType.type !== 'chatCompletions') return
    if (instruct.format_mode === 'sillytavern_openai') {
        return await buildSillyTavernChatCompletionContext({
            apiConfig,
            apiValues,
            messages,
            character,
            user,
            cache,
            instruct,
            tokenizer,
            chatTokenizer,
            maxLength,
            chatId,
            includeLorebooks,
            bypassContextLength,
            messageLoader,
            standaloneTask,
            sillyTavernGenerationType,
            summaryText,
        })
    }

    const completionFeats = apiConfig.request.completionType
    const { characterCache, userCache, instructCache } = cache
    const usePrefix = false
    const { systemPrompt, systemPromptLength } = getSystemPrompt({
        instruct,
        user,
        character,
        userCache,
        characterCache,
        instructCache,
        usePrefix,
    })

    const taskPrompt = standaloneTask?.systemPrompt.trim() ?? ''
    const taskPromptLength = taskPrompt ? await tokenizer(taskPrompt) : 0
    const lorebookPrompt = includeLorebooks
        ? await Lorebooks.buildCharacterLorebookPrompt({
              characterId: character?.id,
              chatId: chatId,
              messages: messages,
              tokenizer: tokenizer,
              maxLength: maxLength,
          })
        : { text: '', length: 0, count: 0 }
    const summaryBlock = formatSummaryBlock(summaryText)
    const initial = systemPrompt + lorebookPrompt.text + summaryBlock
    const authorNotes = await loadAuthorNotes(character?.id, chatId, standaloneTask, (text) =>
        tokenizer(replaceMacrosInternal(text, instruct))
    )
    const summaryLength = summaryBlock ? await tokenizer(summaryBlock) : 0
    let total_length =
        systemPromptLength +
        lorebookPrompt.length +
        taskPromptLength +
        authorNotes.length +
        summaryLength
    let first_message_reached = false
    if (includeLorebooks) Logger.info(`Lorebook entries injected: ${lorebookPrompt.count}`)

    const payload: Message[] = [
        {
            role: completionFeats.systemRole,
            [completionFeats.contentName]: replaceMacrosInternal(initial, instruct),
        },
    ]
    if (taskPrompt) {
        payload.push({
            role: completionFeats.systemRole,
            [completionFeats.contentName]: taskPrompt,
        })
    }
    let hasImage = false
    const messageBuffer: Message[] = []
    let index = messages.length - 1
    for (const message of [...messages].reverse()) {
        const swipe_data = message.swipes[message.swipe_id]
        // special case for claude, prefill may be useful!
        const timestamp_string = `[${swipe_data.send_date.toString().split(' ')[0]} ${swipe_data.send_date.toLocaleTimeString()}]\n`
        const timestamp_length = instruct.timestamp ? await tokenizer(timestamp_string) : 0

        const name_string = `${message.name} :`
        const name_length = instruct.names ? await tokenizer(name_string) : 0
        const { attachments, hasImageNew } = getValidAttachments(
            message,
            completionFeats,
            instruct,
            hasImage
        )

        const swipe_len = await chatTokenizer(message, index)
        const len = swipe_len + name_length + timestamp_length

        if (total_length + len > maxLength && !bypassContextLength) break
        hasImage = hasImageNew

        const prefill = index === messages.length - 1 ? apiValues.prefill : ''
        const messageText = standaloneTask?.preserveRoleplayMacros
            ? protectRoleplayMacros(prefill + swipe_data.swipe)
            : prefill + swipe_data.swipe

        if (!swipe_data.swipe && !prefill && index === messages.length - 1) {
            index--
            continue
        }
        const role = message.is_user ? completionFeats.userRole : completionFeats.assistantRole

        if (attachments.length > 0) {
            const images: ContentTypes[] = await Promise.all(
                attachments.map(async (item) => {
                    const base64data = await readBase64Async(item.uri)
                    if (item.type === 'image') {
                        if (apiConfig.payload.type === 'claude') {
                            return {
                                type: 'image',
                                source: {
                                    type: 'base64',
                                    media_type: item.mime_type,
                                    data: base64data,
                                },
                            }
                        }
                        return {
                            type: 'image_url',
                            image_url: {
                                url: 'data:' + item.mime_type + ';base64,' + base64data,
                            },
                        }
                    }
                    return {
                        type: 'input_audio',
                        input_audio: {
                            data: base64data,
                            format: item.mime_type.split('/')[1],
                        },
                    }
                })
            )

            messageBuffer.push({
                role: role,
                [completionFeats.contentName]: [
                    {
                        type: 'text',
                        text: restoreRoleplayMacros(replaceMacrosInternal(messageText, instruct)),
                    },
                    ...images,
                ],
            })
        } else {
            messageBuffer.push({
                role: role,
                [completionFeats.contentName]: restoreRoleplayMacros(
                    replaceMacrosInternal(messageText, instruct)
                ),
            })
        }
        first_message_reached = index === 0
        total_length += len
        index--
    }

    if (index >= messages.length - 1 && messages.length !== 0) {
        warnNoMessages()
    }

    const examples = character?.mes_example
    if (
        first_message_reached &&
        instruct.examples &&
        examples &&
        total_length + characterCache.examples_length < maxLength
    ) {
        payload[0][completionFeats.contentName] += replaceMacrosInternal(examples, instruct)
        total_length += characterCache.examples_length
    }

    if (apiConfig.features.useFirstMessage && apiValues.firstMessage)
        messageBuffer.push({
            role: completionFeats.userRole,
            [completionFeats.contentName]: apiValues.firstMessage,
        })

    const history = insertAtDepth(
        messageBuffer.reverse(),
        authorNotes.notes.map((note) => ({
            depth: note.depth,
            item: {
                role:
                    note.role === 'system'
                        ? completionFeats.systemRole
                        : note.role === 'user'
                          ? completionFeats.userRole
                          : completionFeats.assistantRole,
                [completionFeats.contentName]: replaceMacrosInternal(note.content, instruct),
            },
        }))
    )
    const output = [...payload, ...history]
    const finalLength = await countMessageTokens(output, tokenizer, completionFeats.contentName)
    if (!standaloneTask) recordContextUsage(chatId, finalLength, maxLength)
    Logger.info(`Approximate Context Size: ${finalLength} tokens`)
    Logger.info(`${(performance.now() - delta).toFixed(2)}ms taken to build context`)
    if (mmkv.getBoolean(AppSettings.PrintContext)) Logger.info(JSON.stringify(output))

    return output
}

export const buildTextCompletionContext = async ({
    apiConfig,
    apiValues,
    messages,
    character,
    user,
    cache,
    instruct,
    tokenizer,
    chatTokenizer,
    maxLength,
    chatId,
    includeLorebooks = true,
    bypassContextLength,
    messageLoader,
    standaloneTask,
    summaryText,
}: ContextBuilderParams) => {
    const delta = performance.now()
    const useSuffix = false
    const { characterCache, userCache, instructCache } = cache

    const { systemPrompt, systemPromptLength } = getSystemPrompt({
        instruct,
        user,
        character,
        userCache,
        characterCache,
        instructCache,
        useSuffix,
    })

    const taskPrompt = standaloneTask?.systemPrompt.trim() ?? ''
    const taskPromptLength = taskPrompt ? await tokenizer(taskPrompt) : 0
    const lorebookPrompt = includeLorebooks
        ? await Lorebooks.buildCharacterLorebookPrompt({
              characterId: character?.id,
              chatId: chatId,
              messages: messages,
              tokenizer: tokenizer,
              maxLength: maxLength,
          })
        : { text: '', length: 0, count: 0 }
    const summaryBlock = formatSummaryBlock(summaryText)
    let payload = systemPrompt + lorebookPrompt.text + summaryBlock
    const authorNotes = await loadAuthorNotes(character?.id, chatId, standaloneTask, (text) =>
        tokenizer(formatTextNote(text, instruct))
    )
    const summaryLength = summaryBlock ? await tokenizer(summaryBlock) : 0
    const payloadLength =
        systemPromptLength +
        lorebookPrompt.length +
        taskPromptLength +
        authorNotes.length +
        summaryLength
    if (includeLorebooks) Logger.info(`Lorebook entries injected: ${lorebookPrompt.count}`)

    // suffix must be delayed for example messages
    const message_shards: string[] = []
    let message_acc_length = 0
    let is_last = true
    let index = messages.length - 1

    const wrap_string = `\n`
    const wrap_length = instruct.wrap ? await tokenizer(wrap_string) : 0

    // we use this to check if the first message is reached
    // this is needed to check if examples should be added
    let first_message_reached = false

    // we require lengths for names if use_names is enabled
    for (const message of [...messages].reverse()) {
        const swipe_len = await chatTokenizer(message, index)
        const swipe_data = message.swipes[message.swipe_id]

        /** Accumulate total string length
         *  The context builder MUST retain context length below the
         *  context limit, especially for local gens to prevent truncation
         * **/

        let instruct_len = message.is_user
            ? instructCache.input_prefix_length
            : is_last
              ? instructCache.last_output_prefix_length
              : instructCache.output_suffix_length

        // for last message, we want to skip the end token to allow the LLM to generate

        if (!is_last)
            instruct_len += message.is_user
                ? instructCache.input_suffix_length
                : instructCache.output_suffix_length

        const timestamp_string = `[${swipe_data.send_date.toString().split(' ')[0]} ${swipe_data.send_date.toLocaleTimeString()}]\n`
        const timestamp_length = instruct.timestamp ? await tokenizer(timestamp_string) : 0

        const name_string = `${message.name}: `
        const name_length = instruct.names ? await tokenizer(name_string) : 0

        const shard_length = swipe_len + instruct_len + name_length + timestamp_length + wrap_length

        // check if within context window
        if (message_acc_length + payloadLength + shard_length > maxLength && !bypassContextLength) {
            break
        }

        // apply strings

        let message_shard = message.is_user
            ? instruct.input_prefix
            : is_last
              ? instruct.last_output_prefix
              : instruct.output_prefix

        if (instruct.timestamp) message_shard += timestamp_string

        if (instruct.names) message_shard += name_string

        message_shard += standaloneTask?.preserveRoleplayMacros
            ? protectRoleplayMacros(swipe_data.swipe)
            : swipe_data.swipe

        if (!is_last) {
            message_shard += `${message.is_user ? instruct.input_suffix : instruct.output_suffix}`
        }

        if (instruct.wrap) {
            message_shard += wrap_string
        }

        first_message_reached = index === 0

        // ensure no more is_last checks after this
        is_last = false
        message_acc_length += shard_length
        message_shards.unshift(message_shard)
        index--
    }

    if (index >= messages.length - 1 && messages.length !== 0) {
        warnNoMessages()
    }

    const examples = character?.mes_example
    if (
        first_message_reached &&
        instruct.examples &&
        examples &&
        message_acc_length + payloadLength + characterCache.examples_length < maxLength
    ) {
        payload += examples
        message_acc_length += characterCache.examples_length
    }

    payload += instruct.system_suffix
    const message_acc = insertAtDepth(
        message_shards,
        authorNotes.notes.map((note) => ({
            depth: note.depth,
            item: formatTextNote(note.content, instruct),
        }))
    ).join('')
    if (taskPrompt) {
        payload = [
            replaceMacrosInternal(payload, instruct),
            taskPrompt,
            replaceMacrosInternal(message_acc, instruct),
        ]
            .filter(Boolean)
            .join('\n')
    } else {
        payload = replaceMacrosInternal(payload + message_acc, instruct)
    }

    payload = restoreRoleplayMacros(payload)

    const finalLength = await tokenizer(payload)
    if (!standaloneTask) recordContextUsage(chatId, finalLength, maxLength)
    Logger.info(`Approximate Context Size: ${finalLength} tokens`)
    Logger.info(`${(performance.now() - delta).toFixed(2)}ms taken to build context`)

    if (mmkv.getBoolean(AppSettings.PrintContext)) Logger.info(payload)

    return payload
}

const thinkRule = buildThinkRules()

const getMacroRules = (instruct: InstructType) => {
    const data: Macro[] = []
    if (instruct.hide_think_tags) {
        data.push(...thinkRule)
    }
    // for expansion
    return data
}

// Legacy builders have no preset slot, so summaries sit after the system prompt and lore.
const formatSummaryBlock = (summaryText?: string) =>
    summaryText ? `\n[Summary of earlier conversation]\n${summaryText}\n[/Summary]\n` : ''

// Text completion has no roles, so notes go in as system turns of the instruct format.
const formatTextNote = (text: string, instruct: InstructType) =>
    `${instruct.system_prefix}${text}${instruct.system_suffix}${instruct.wrap ? '\n' : ''}`

type LoadedAuthorNotes = { notes: AuthorNotes.Note[]; length: number }

const loadAuthorNotes = async (
    characterId: number | undefined,
    chatId: number | undefined,
    standaloneTask: StandaloneTaskContext | undefined,
    countTokens: (text: string) => Promise<number> | number
): Promise<LoadedAuthorNotes> => {
    if (standaloneTask) return { notes: [], length: 0 }
    const notes = await AuthorNotes.db.query.activeForChat(characterId, chatId)
    let length = 0
    for (const note of notes) length += await countTokens(note.content)
    if (notes.length) Logger.info(`Author notes injected: ${notes.length}`)
    return { notes, length }
}

const replaceMacrosInternal = (data: string, instruct: InstructType) => {
    return replaceMacros(data, { extraMacros: getMacroRules(instruct) })
}

const getValidAttachments = (
    entry: ChatEntry,
    config: {
        type: 'chatCompletions'
        userRole: string
        systemRole: string
        assistantRole: string
        contentName: string
        supportsAudio?: boolean
        supportsImages?: boolean
    },
    instruct: InstructType,
    hasImage: boolean
) => {
    let hasImageNew = hasImage
    const audioAttachments = entry.attachments.filter(
        (item) => item.type === 'audio' && instruct.send_audio && config.supportsAudio
    )

    let imageAttachments: typeof entry.attachments = []
    if (instruct.send_images && config.supportsImages) {
        const images = entry.attachments.filter((item) => item.type === 'image')
        if (instruct.last_image_only && images.length > 0) {
            if (!hasImageNew) {
                hasImageNew = true
                imageAttachments = [images[images.length - 1]]
            }
        } else {
            imageAttachments = images
        }
    }
    const attachments = [...audioAttachments, ...imageAttachments]
    return { hasImageNew, attachments }
}

export const getSystemPrompt = ({
    instruct,
    user,
    character,
    userCache,
    characterCache,
    instructCache,
    usePrefix = true,
    useSuffix = true,
}: {
    instruct: InstructType
    user?: CharacterCardData
    character?: CharacterCardData
    userCache: CharacterTokenCache
    characterCache: CharacterTokenCache
    instructCache: InstructTokenCache
    usePrefix?: boolean
    useSuffix?: boolean
}) => {
    let systemPrompt = instruct.system_prompt_format
    if (systemPrompt === undefined) {
        Logger.warn('System Prompt Format is undefined, falling back to default')
        systemPrompt = defaultSystemPromptFormat
    }
    if (systemPrompt === '') {
        Logger.warn('System Prompt Format is blank')
    }

    let systemPromptLength = 0
    const useCharacterSystemPromptOverride =
        !!character?.system_prompt_override_enabled && !!character.system_prompt.trim()
    const macros = [
        {
            macro: '{{system_prefix}}',
            value: (usePrefix && instruct.system_prefix) || '',
            length: instructCache.system_prefix_length,
        },
        {
            macro: '{{system_suffix}}',
            value: (useSuffix && instruct.system_suffix) || '',
            length: instructCache.system_suffix_length,
        },
        {
            macro: '{{system_prompt}}',
            value: useCharacterSystemPromptOverride
                ? character?.system_prompt
                : (instruct.system_prompt ?? ''),
            length: useCharacterSystemPromptOverride
                ? characterCache.system_prompt_length
                : instructCache.system_prompt_length,
        },
        {
            macro: '{{character_desc}}',
            value: character?.description ?? '',
            length: characterCache.description_length,
        },
        {
            macro: '{{user_desc}}',
            value: user?.description ?? '',
            length: userCache.description_length,
        },
        {
            macro: '{{personality}}',
            value: instruct.personality ? (character?.personality ?? '') : '',
            length: instruct.personality ? characterCache.personality_length : 0,
        },
        {
            macro: '{{scenario}}',
            value: instruct.scenario ? (character?.scenario ?? '') : '',
            length: instruct.scenario ? characterCache.scenario_length : 0,
        },
    ]
    macros.forEach((m) => {
        systemPrompt = systemPrompt.replaceAll(m.macro, m.value)
        systemPromptLength += m.length
    })
    return { systemPrompt, systemPromptLength }
}

const countMessageTokens = async (
    messages: Message[],
    tokenizer: ContextBuilderParams['tokenizer'],
    contentName: string
) => {
    let total = 0
    for (const message of messages) {
        const content = message[contentName]
        if (typeof content === 'string') total += await tokenizer(content)
        else if (Array.isArray(content)) {
            for (const part of content) {
                if ('text' in part) total += await tokenizer(part.text)
            }
        }
    }
    return total
}

const warnNoMessages = () => {
    Logger.warnToast('No messages added. Check Logs.')
    Logger.warn(
        'No messages were added to the context. This can be caused by:\n- Generated Length is too high, lower it in Formatting\n- Your context length is too low\n- Your first message is too long'
    )
}
