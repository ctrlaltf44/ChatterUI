import { AppSettings } from '@lib/constants/GlobalValues'
import { protectRoleplayMacros, restoreRoleplayMacros } from '@lib/engine/CharacterTaskChat'
import { AuthorNotes } from '@lib/state/AuthorNotes'
import { ChatEntry } from '@lib/state/Chat'
import { Logger } from '@lib/state/Logger'
import { Lorebooks } from '@lib/state/Lorebooks'
import { replaceMacros } from '@lib/state/Macros'
import { recordContextUsage } from '@lib/state/Summaries'
import { mmkv } from '@lib/storage/MMKV'
import { readBase64Async } from '@lib/utils/File'
import { Macro } from '@lib/utils/Macros'
import {
    getSpaceReplacementCharacter,
    getSpaceReplacementInstruction,
    parseSillyTavernJSONFields,
    SillyTavernPrompt,
    SillyTavernPromptOrderEntry,
    SillyTavernPromptRole,
} from '@lib/utils/SillyTavernPreset'

import type { ContextBuilderParams, Message } from './ContextBuilder'
import { insertAtDepth } from './InsertAtDepth'
import { postProcessSillyTavernMessages } from './SillyTavernPromptPostProcessing'

type ContentTypes =
    | { type: 'input_text' | 'text'; text: string }
    | { type: 'image_url'; image_url: { url: string } }
    | { type: 'image'; source: { type: 'base64'; media_type: string; data: string } }
    | { type: 'input_audio'; input_audio: { data: string; format: string } }

export const buildSillyTavernChatCompletionContext = async (params: ContextBuilderParams) => {
    const delta = performance.now()
    const { apiConfig, apiValues, messages, character, instruct, tokenizer, maxLength } = params

    if (apiConfig.request.completionType.type !== 'chatCompletions') return

    const completionFeats = apiConfig.request.completionType
    const preset = parseSillyTavernJSONFields(instruct)
    const activeProfile =
        preset.prompt_order.find(
            (profile) => `${profile.character_id}` === instruct.sillytavern_active_order_id
        ) ?? preset.prompt_order[0]

    if (!activeProfile) {
        Logger.errorToast('Prompt preset has no prompt order profile.')
        return []
    }

    const taskPrompt = params.standaloneTask?.systemPrompt.trim() ?? ''
    const excludedPromptIdentifiers = new Set(
        params.standaloneTask?.excludedSillyTavernPromptIdentifiers ?? []
    )
    if (params.standaloneTask) excludedPromptIdentifiers.add('chatHistory')

    const lorebookPrompt = params.includeLorebooks
        ? await Lorebooks.buildCharacterLorebookPrompt({
              characterId: character?.id,
              chatId: params.chatId,
              messages: messages,
              tokenizer: tokenizer,
              maxLength: maxLength,
          })
        : { text: '', rawText: '', beforeText: '', afterText: '', length: 0, count: 0 }

    if (params.includeLorebooks) Logger.info(`Lorebook entries injected: ${lorebookPrompt.count}`)

    const promptMap = new Map(preset.prompts.map((prompt) => [prompt.identifier, prompt]))
    const generationType = params.sillyTavernGenerationType?.trim().toLowerCase() || 'normal'
    const enabledEntries = activeProfile.order.filter((entry) => {
        if (!entry.enabled || excludedPromptIdentifiers.has(entry.identifier)) return false
        return shouldTriggerPrompt(promptMap.get(entry.identifier), generationType)
    })
    const rawLorebookPrompt = lorebookPrompt.rawText ?? lorebookPrompt.text
    const worldInfoBefore = lorebookPrompt.beforeText ?? rawLorebookPrompt
    const worldInfoAfter = lorebookPrompt.afterText ?? ''
    const promptState = {
        settings: preset.settings,
        lorebookPrompt: rawLorebookPrompt,
        summary: params.summaryText ?? '',
        summaryPlaced: false,
        worldInfoBefore: formatWorldInfo(worldInfoBefore, preset.settings.wi_format),
        worldInfoAfter: formatWorldInfo(worldInfoAfter, preset.settings.wi_format),
        lastChatMessage: getLastChatMessage(messages),
        input: apiValues.firstMessage || '',
        materialized: new Map<SillyTavernPrompt, string>(),
    }

    const relativeMessages: Message[] = []
    const absolutePrompts: SillyTavernPrompt[] = []
    let chatHistoryInserted = false

    for (const entry of enabledEntries) {
        const prompt = promptMap.get(entry.identifier)
        if (!prompt) continue
        if (prompt.injection_position === 1) {
            absolutePrompts.push(prompt)
            continue
        }

        if (prompt.identifier === 'chatHistory') {
            chatHistoryInserted = true
            continue
        }

        const materialized = materializePrompt(prompt, params, promptState)
        if (!materialized) continue
        relativeMessages.push(createMessage(prompt.role ?? 'system', materialized, params))
    }

    // Presets without a summary slot still get it, just before the chat history.
    const summaryFallback =
        promptState.summary && !promptState.summaryPlaced
            ? [
                  createMessage(
                      'system',
                      `[Summary of earlier conversation]\n${promptState.summary}`,
                      params
                  ),
              ]
            : []
    if (!params.standaloneTask) {
        const notes = await AuthorNotes.db.query.activeForChat(character?.id, params.chatId)
        absolutePrompts.push(...notes.map(authorNoteToPrompt))
    }

    const taskMessages = taskPrompt ? [createRawMessage('system', taskPrompt, params)] : []
    const mandatoryLength = await countMessages(
        [...relativeMessages, ...taskMessages, ...summaryFallback],
        tokenizer,
        completionFeats.contentName
    )
    const absoluteLength = await countPrompts(absolutePrompts, params, promptState)

    if (mandatoryLength + absoluteLength > maxLength && !params.bypassContextLength) {
        Logger.errorToast('Prompt preset blocks exceed context length.')
        Logger.error('Prompt preset mandatory blocks exceed context length.')
        return []
    }

    const historyMessages = params.standaloneTask
        ? await buildHistoryMessages(params, mandatoryLength + absoluteLength)
        : chatHistoryInserted
          ? [
                ...summaryFallback,
                ...(await buildHistoryMessages(params, mandatoryLength + absoluteLength)),
            ]
          : []

    const assembled = params.standaloneTask
        ? relativeMessages
        : insertHistoryAtMarker(
              relativeMessages,
              historyMessages,
              enabledEntries,
              promptMap,
              params,
              promptState
          )

    const withInjections = applyAbsoluteInjections(assembled, absolutePrompts, params, promptState)
    const withTask = params.standaloneTask
        ? [...withInjections, ...taskMessages, ...historyMessages]
        : withInjections
    const finalMessageMode = preset.settings.chatterui_final_message
    const withPrefill = params.standaloneTask
        ? withTask
        : finalMessageMode === 'last_user'
          ? moveLastUserMessageToEnd(withTask, historyMessages, completionFeats.userRole)
          : finalMessageMode === 'no_prefill'
            ? withTask
            : applyAssistantPrefill(withTask, params, promptState)
    const output = preset.settings.squash_system_messages
        ? squashSystemMessages(withPrefill, completionFeats.systemRole, completionFeats.contentName)
        : withPrefill
    const postProcessedRaw = postProcessSillyTavernMessages(
        output,
        preset.settings.custom_prompt_post_processing,
        {
            assistantRole: completionFeats.assistantRole,
            charName: character?.name ?? '',
            contentName: completionFeats.contentName,
            systemRole: completionFeats.systemRole,
            userName: params.user?.name ?? '',
            userRole: completionFeats.userRole,
        }
    )
    const postProcessed = applySpaceReplacementInstruction(
        postProcessedRaw,
        getSpaceReplacementCharacter(preset.settings),
        completionFeats.systemRole,
        completionFeats.contentName
    )

    const contextSize =
        mandatoryLength +
        absoluteLength +
        (await countMessages(historyMessages, tokenizer, completionFeats.contentName))
    if (!params.standaloneTask) recordContextUsage(params.chatId, contextSize, maxLength)
    Logger.info(`Approximate Context Size: ${contextSize} tokens`)
    Logger.info(`${(performance.now() - delta).toFixed(2)}ms taken to build prompt preset context`)
    if (mmkv.getBoolean(AppSettings.PrintContext)) Logger.info(JSON.stringify(postProcessed))

    return postProcessed
}

const applySpaceReplacementInstruction = (
    messages: Message[],
    replacement: string | null,
    systemRole: string,
    contentName: string
) => {
    if (!replacement) return messages
    const instruction = getSpaceReplacementInstruction(replacement)
    const first = messages[0]
    if (first?.role !== systemRole) {
        return [{ role: systemRole, [contentName]: instruction }, ...messages]
    }
    const content = first[contentName]
    const merged = Array.isArray(content)
        ? [...content, { type: 'text' as const, text: instruction }]
        : [content, instruction].filter(Boolean).join('\n\n')
    return [{ ...first, [contentName]: merged }, ...messages.slice(1)]
}

const insertHistoryAtMarker = (
    relativeMessages: Message[],
    historyMessages: Message[],
    order: SillyTavernPromptOrderEntry[],
    promptMap: Map<string, SillyTavernPrompt>,
    params: ContextBuilderParams,
    promptState: PromptState
) => {
    const output: Message[] = []
    let relativeIndex = 0
    let inserted = false

    for (const entry of order) {
        const prompt = promptMap.get(entry.identifier)
        if (!prompt || prompt.injection_position === 1) continue

        if (entry.identifier === 'chatHistory') {
            output.push(...historyMessages)
            inserted = true
            continue
        }

        const materialized = materializePrompt(prompt, params, promptState)
        if (!materialized) continue
        output.push(relativeMessages[relativeIndex])
        relativeIndex++
    }

    if (!inserted) output.push(...historyMessages)
    return output.filter(Boolean)
}

type PromptState = {
    settings: Record<string, unknown>
    lorebookPrompt: string
    summary: string
    // True once a preset prompt used the summary via marker or macro.
    summaryPlaced: boolean
    worldInfoBefore: string
    worldInfoAfter: string
    lastChatMessage: string
    input: string
    // Each prompt is expanded once per build so variable macros run once.
    materialized: Map<SillyTavernPrompt, string>
}

const shouldTriggerPrompt = (prompt: SillyTavernPrompt | undefined, generationType: string) => {
    if (!prompt) return false
    if (!Array.isArray(prompt.injection_trigger) || prompt.injection_trigger.length === 0) {
        return true
    }
    return prompt.injection_trigger.includes(generationType)
}

// Author notes reuse the preset's depth injection, so macros and budgeting apply to them too.
const authorNoteToPrompt = (note: AuthorNotes.Note): SillyTavernPrompt => ({
    identifier: `author_note_${note.id}`,
    name: note.name,
    role: note.role,
    content: note.content,
    injection_position: 1,
    injection_depth: Math.max(0, note.depth),
    injection_order: note.priority,
    forbid_overrides: true,
})

const materializePrompt = (
    prompt: SillyTavernPrompt,
    params: ContextBuilderParams,
    promptState: PromptState
) => {
    const cached = promptState.materialized.get(prompt)
    if (cached !== undefined) return cached
    const content = expandPrompt(prompt, params, promptState)
    promptState.materialized.set(prompt, content)
    return content
}

const expandPrompt = (
    prompt: SillyTavernPrompt,
    params: ContextBuilderParams,
    promptState: PromptState
) => {
    const { character, instruct, user } = params
    const settings = promptState.settings

    const useCharacterSystemPromptOverride =
        !!character?.system_prompt_override_enabled && !!character.system_prompt.trim()
    const systemPrompt = useCharacterSystemPromptOverride
        ? character?.system_prompt
        : instruct.system_prompt
    const macroValues = {
        char: character?.name ?? '',
        user: user?.name ?? '',
        userDescription: user?.description ?? '',
        scenario: character?.scenario ?? '',
        personality: character?.personality ?? '',
        description: character?.description ?? '',
        mesExamples: character?.mes_example ?? '',
        lorebook: promptState.lorebookPrompt,
        summary: promptState.summary,
        system_prompt: systemPrompt ?? '',
        lastChatMessage: promptState.lastChatMessage,
        input: promptState.input,
        original: '',
    }

    const markerContent: Record<string, string> = {
        charDescription: character?.description ?? '',
        charPersonality: formatSettingBlock(
            settings.personality_format,
            character?.personality ?? ''
        ),
        scenario: formatSettingBlock(settings.scenario_format, character?.scenario ?? ''),
        personaDescription: user?.description ?? '',
        worldInfoBefore: promptState.worldInfoBefore,
        dialogueExamples: character?.mes_example ?? '',
        worldInfoAfter: promptState.worldInfoAfter,
        summary: promptState.summary,
        main: prompt.content ?? '',
        jailbreak: prompt.content ?? '',
        nsfw: prompt.content ?? '',
        enhanceDefinitions: prompt.content ?? '',
    }

    let content =
        prompt.marker && markerContent[prompt.identifier] !== undefined
            ? markerContent[prompt.identifier]
            : (markerContent[prompt.identifier] ?? prompt.content ?? '')
    const original = replaceSillyTavernMacros(content, macroValues)

    if (
        prompt.identifier === 'main' &&
        useCharacterSystemPromptOverride &&
        prompt.forbid_overrides !== true
    ) {
        content = character?.system_prompt ?? ''
    } else if (
        prompt.identifier === 'jailbreak' &&
        !!character?.post_history_instructions?.trim() &&
        prompt.forbid_overrides !== true
    ) {
        content = character.post_history_instructions
    }

    if (
        promptState.summary &&
        (/{{summar(y|ies)}}/.test(content) || (prompt.marker && prompt.identifier === 'summary'))
    )
        promptState.summaryPlaced = true
    return replaceSillyTavernMacros(content, { ...macroValues, original })
}

const replaceSillyTavernMacros = (
    content: string,
    values: {
        char: string
        user: string
        userDescription: string
        scenario: string
        personality: string
        description: string
        mesExamples: string
        lorebook: string
        summary: string
        system_prompt: string
        lastChatMessage: string
        input: string
        original: string
    }
) => {
    const extraMacros: Macro[] = [
        { macro: /{{char}}/g, value: values.char },
        { macro: /{{user}}/g, value: values.user },
        { macro: /{{scenario}}/g, value: values.scenario },
        { macro: /{{personality}}/g, value: values.personality },
        { macro: /{{description}}/g, value: values.description },
        { macro: /{{character_description}}/g, value: values.description },
        { macro: /{{char_description}}/g, value: values.description },
        { macro: /{{charDescription}}/g, value: values.description },
        { macro: /{{character_desc}}/g, value: values.description },
        { macro: /{{persona}}/g, value: values.userDescription },
        { macro: /{{persona_description}}/g, value: values.userDescription },
        { macro: /{{user_description}}/g, value: values.userDescription },
        { macro: /{{mesExamples}}/g, value: values.mesExamples },
        { macro: /{{mes_examples}}/g, value: values.mesExamples },
        { macro: /{{example_greetings}}/g, value: values.mesExamples },
        { macro: /{{char_examples}}/g, value: values.mesExamples },
        { macro: /{{worldInfoBefore}}/g, value: values.lorebook },
        { macro: /{{worldInfo}}/g, value: values.lorebook },
        { macro: /{{lorebook}}/g, value: values.lorebook },
        { macro: /{{lorebooks}}/g, value: values.lorebook },
        { macro: /{{summary}}/g, value: values.summary },
        { macro: /{{summaries}}/g, value: values.summary },
        { macro: /{{system_prompt}}/g, value: values.system_prompt },
        { macro: /{{original}}/g, value: values.original },
        { macro: /{{lastChatMessage}}/g, value: values.lastChatMessage },
        { macro: /{{input}}/g, value: values.input },
        { macro: /{{user_prompt}}/g, value: values.input },
    ]
    return replaceMacros(content, { extraMacros })
}

const formatSettingBlock = (format: unknown, raw: string) => {
    if (!raw.trim()) return ''
    if (typeof format !== 'string' || !format.trim()) return raw
    if (format.includes('{{personality}}')) return format.replaceAll('{{personality}}', raw)
    if (format.includes('{{scenario}}')) return format.replaceAll('{{scenario}}', raw)
    return `${format}\n${raw}`
}

const formatWorldInfo = (raw: string, format: unknown) => {
    if (!raw) return ''
    if (typeof format !== 'string' || !format.trim()) return raw
    return format.replace(/{(\d+)}/g, (match, index) => (index === '0' ? raw : match))
}

const buildHistoryMessages = async (params: ContextBuilderParams, reservedLength: number) => {
    const { apiConfig, apiValues, messages, instruct, tokenizer, chatTokenizer, maxLength } = params
    if (apiConfig.request.completionType.type !== 'chatCompletions') return []
    const completionFeats = apiConfig.request.completionType

    let totalLength = reservedLength
    let hasImage = false
    let index = messages.length - 1
    const buffer: Message[] = []

    for (const message of [...messages].reverse()) {
        const swipeData = message.swipes[message.swipe_id]
        const timestampString = `[${swipeData.send_date.toString().split(' ')[0]} ${swipeData.send_date.toLocaleTimeString()}]\n`
        const timestampLength = instruct.timestamp ? await tokenizer(timestampString) : 0
        const nameString = `${message.name} :`
        const nameLength = instruct.names ? await tokenizer(nameString) : 0
        const swipeLength = await chatTokenizer(message, index)
        const length = swipeLength + nameLength + timestampLength

        if (totalLength + length > maxLength && !params.bypassContextLength) break

        const prefill = index === messages.length - 1 ? apiValues.prefill : ''
        if (!swipeData.swipe && !prefill && index === messages.length - 1) {
            index--
            continue
        }

        const { attachments, hasImageNew } = getValidAttachments(
            message,
            completionFeats,
            instruct,
            hasImage
        )
        hasImage = hasImageNew

        const role = message.is_user ? 'user' : 'assistant'
        const messageText = params.standaloneTask?.preserveRoleplayMacros
            ? protectRoleplayMacros(prefill + swipeData.swipe)
            : prefill + swipeData.swipe
        const content = restoreRoleplayMacros(replaceMacros(messageText))

        if (attachments.length > 0) {
            const media: ContentTypes[] = await Promise.all(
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

            buffer.push({
                role: mapRole(role, params),
                [completionFeats.contentName]: [{ type: 'text', text: content }, ...media],
            })
        } else {
            buffer.push(createMessage(role, content, params))
        }

        totalLength += length
        index--
    }

    if (index >= messages.length - 1 && messages.length !== 0) {
        Logger.warnToast('No messages added. Check Logs.')
    }

    if (apiConfig.features.useFirstMessage && apiValues.firstMessage) {
        buffer.push(createMessage('user', apiValues.firstMessage, params))
    }

    return buffer.reverse()
}

const applyAbsoluteInjections = (
    messages: Message[],
    prompts: SillyTavernPrompt[],
    params: ContextBuilderParams,
    promptState: PromptState
) => {
    const injections = prompts
        .map((prompt) => ({
            prompt: prompt,
            content: materializePrompt(prompt, params, promptState),
        }))
        .filter((item) => item.content)
        .sort((a, b) => {
            const depthDiff = (a.prompt.injection_depth ?? 4) - (b.prompt.injection_depth ?? 4)
            if (depthDiff !== 0) return depthDiff
            const orderDiff = (b.prompt.injection_order ?? 100) - (a.prompt.injection_order ?? 100)
            if (orderDiff !== 0) return orderDiff
            return roleSort(a.prompt.role) - roleSort(b.prompt.role)
        })

    return insertAtDepth(
        messages,
        injections.map((injection) => ({
            depth: injection.prompt.injection_depth ?? 4,
            item: createMessage(injection.prompt.role ?? 'system', injection.content, params),
        }))
    )
}

// Sends the newest user message after every preset prompt and depth injection.
const moveLastUserMessageToEnd = (
    messages: Message[],
    historyMessages: Message[],
    userRole: string
) => {
    const lastUser = [...historyMessages].reverse().find((message) => message.role === userRole)
    const index = lastUser ? messages.lastIndexOf(lastUser) : -1
    if (index === -1 || index === messages.length - 1) return messages
    return [...messages.slice(0, index), ...messages.slice(index + 1), lastUser!]
}

const applyAssistantPrefill = (
    messages: Message[],
    params: ContextBuilderParams,
    promptState: PromptState
) => {
    const prefill =
        typeof promptState.settings.assistant_prefill === 'string'
            ? promptState.settings.assistant_prefill.trim()
            : ''
    if (!prefill || params.apiConfig.payload.type === 'claude') return messages
    return [...messages, createMessage('assistant', prefill, params)]
}

const squashSystemMessages = (messages: Message[], systemRole: string, contentName: string) => {
    const output: Message[] = []
    for (const message of messages) {
        const previous = output[output.length - 1]
        if (
            previous?.role === systemRole &&
            message.role === systemRole &&
            typeof previous[contentName] === 'string' &&
            typeof message[contentName] === 'string'
        ) {
            previous[contentName] = `${previous[contentName]}\n${message[contentName]}`
            continue
        }
        output.push({ ...message })
    }
    return output
}

const createMessage = (
    role: SillyTavernPromptRole,
    content: string,
    params: ContextBuilderParams
): Message => {
    if (params.apiConfig.request.completionType.type !== 'chatCompletions') {
        return { role, content }
    }
    const message = params.standaloneTask?.preserveRoleplayMacros
        ? protectRoleplayMacros(content)
        : content
    return {
        role: mapRole(role, params),
        [params.apiConfig.request.completionType.contentName]: restoreRoleplayMacros(
            replaceMacros(message)
        ),
    }
}

const createRawMessage = (
    role: SillyTavernPromptRole,
    content: string,
    params: ContextBuilderParams
): Message => {
    if (params.apiConfig.request.completionType.type !== 'chatCompletions') {
        return { role, content }
    }
    return {
        role: mapRole(role, params),
        [params.apiConfig.request.completionType.contentName]: content,
    }
}

const mapRole = (role: SillyTavernPromptRole, params: ContextBuilderParams) => {
    if (params.apiConfig.request.completionType.type !== 'chatCompletions') return role
    switch (role) {
        case 'user':
            return params.apiConfig.request.completionType.userRole
        case 'assistant':
            return params.apiConfig.request.completionType.assistantRole
        case 'system':
        default:
            return params.apiConfig.request.completionType.systemRole
    }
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
    instruct: ContextBuilderParams['instruct'],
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

const countPrompts = async (
    prompts: SillyTavernPrompt[],
    params: ContextBuilderParams,
    promptState: PromptState
) => {
    let count = 0
    for (const prompt of prompts) {
        count += await params.tokenizer(materializePrompt(prompt, params, promptState))
    }
    return count
}

const countMessages = async (
    messages: Message[],
    tokenizer: ContextBuilderParams['tokenizer'],
    contentName: string
) => {
    let count = 0
    for (const message of messages) {
        const content = message[contentName]
        if (typeof content === 'string') count += await tokenizer(content)
        else if (Array.isArray(content)) {
            for (const item of content) {
                if ('text' in item) count += await tokenizer(item.text)
            }
        }
    }
    return count
}

const getLastChatMessage = (messages: ChatEntry[]) => {
    const last = messages[messages.length - 1]
    if (!last) return ''
    return last.swipes[last.swipe_id]?.swipe ?? ''
}

const roleSort = (role?: SillyTavernPromptRole) => {
    if (role === 'system') return 0
    if (role === 'user') return 1
    return 2
}
