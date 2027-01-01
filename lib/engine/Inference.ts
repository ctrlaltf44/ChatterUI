import BackgroundService from 'react-native-background-actions'

import { AppSettings } from '@lib/constants/GlobalValues'
import { SamplerID } from '@lib/constants/SamplerData'
import { buildThinkRules, buildUnclosedThinkRules } from '@lib/markdown/ThinkTags'
import { ChatEntry, Chats, useInference } from '@lib/state/Chat'
import { useChatInputTextStore } from '@lib/state/components/ChatInput'
import { Instructs } from '@lib/state/Instructs'
import { replaceMacros } from '@lib/state/Macros'
import { SamplersManager } from '@lib/state/SamplerState'
import { Summaries } from '@lib/state/Summaries'
import { mmkv } from '@lib/storage/MMKV'
import {
    buildCharacterRevisionOutputContract,
    CharacterDraft,
    emptyCharacterDraft,
    parseCharacterDraftResponse,
    detectLazyFieldUpdates,
    instructionRequestsRewrite,
    parseCharacterDraftRevisionResponse,
    resolveCharacterRevision,
} from '@lib/utils/CharacterDraft'
import { replacePromptVariables } from '@lib/utils/PromptVariables'
import {
    normalizeChatterUIThinkingFormats,
    parseSillyTavernJSONFields,
    SillyTavernOpenAIPreset,
    SillyTavernPrompt,
} from '@lib/utils/SillyTavernPreset'

import { CharacterCardData, Characters } from '../state/Characters'
import { Logger } from '../state/Logger'
import { APIBuilderParams, buildAndSendRequest } from './API/APIBuilder'
import { APIConfiguration, APIValues } from './API/APIBuilder.types'
import { APIManager, normalizeEndpoint } from './API/APIManagerState'
import {
    appendCharacterTaskResponse,
    CharacterReferenceImage,
    createCharacterTaskAuthor,
    createCharacterTaskMessages,
    createCharacterTaskSetupMessages,
    serializeCharacterTaskCard,
} from './CharacterTaskChat'
import { Tokenizer } from './Tokenizer'

export async function regenerateResponse(swipeId: number, regenCache: boolean = true) {
    const charName = Characters.useCharacterStore.getState().card?.name
    const messagesLength = Chats.useChatState.getState()?.data?.messages?.length ?? -1
    const message = Chats.useChatState.getState()?.data?.messages?.[messagesLength - 1]

    Logger.info('Regenerate Response' + (regenCache ? '' : ' , Resetting Message'))

    if (message?.is_user) {
        await Chats.useChatState.getState().addEntry(charName ?? '', true, '')
    } else if (messagesLength && messagesLength !== 1) {
        let replacement = ''

        if (regenCache) replacement = message?.swipes[message.swipe_id].regen_cache ?? ''
        else Chats.useChatState.getState().resetRegenCache()

        if (replacement) Chats.useChatState.getState().setBuffer({ data: replacement })
        await Chats.useChatState.getState().updateEntry(messagesLength - 1, replacement, {
            updateFinished: true,
            updateStarted: true,
            resetTimings: true,
        })
    }
    await generateResponse(swipeId, 'regenerate')
}

export async function continueResponse(swipeId: number) {
    Logger.info(`Continuing Response`)
    Chats.useChatState.getState().setRegenCache()
    Chats.useChatState.getState().insertLastToBuffer()
    await generateResponse(swipeId, 'continue')
}

const completionTaskOptions = {
    taskName: 'chatterui_completion_task',
    taskTitle: 'Running completion...',
    taskDesc: 'ChatterUI is running a completion task',
    taskIcon: {
        name: 'ic_launcher',
        type: 'mipmap',
    },
    color: '#403737',
    linkingURI: 'chatterui://',
    progressBar: {
        max: 1,
        value: 0,
        indeterminate: true,
    },
}

export async function generateResponse(swipeId: number, generationType = 'normal') {
    if (useInference.getState().nowGenerating) {
        Logger.infoToast('Generation already in progress')
        return
    }
    const chatState = Chats.useChatState.getState()
    chatState.startGenerating(swipeId)
    const messageIndex = chatState.data?.messages.findIndex((message) =>
        message.swipes.some((swipe) => swipe.id === swipeId)
    )
    if (messageIndex !== undefined && messageIndex >= 0) {
        const message = chatState.data?.messages[messageIndex]
        const swipe = message?.swipes.find((candidate) => candidate.id === swipeId)
        await chatState.updateEntry(messageIndex, swipe?.swipe ?? '', {
            updateStarted: true,
            verifySwipeId: swipeId,
        })
    }
    Logger.info(`Obtaining response.`)
    await BackgroundService.start(() => chatInferenceStream(generationType), completionTaskOptions)
}

export async function generateImpersonation() {
    if (useInference.getState().nowGenerating) {
        Logger.infoToast('Generation already in progress')
        return
    }
    useChatInputTextStore.getState().startImpersonation()
    useInference.getState().startGenerating(-1)
    Logger.info(`Obtaining impersonation response.`)
    await BackgroundService.start(impersonationStream, {
        ...completionTaskOptions,
        taskTitle: 'Running impersonation...',
        taskDesc: 'ChatterUI is generating an impersonated message',
    })
}

type GreetingGenerationParams = {
    direction: string
    onData: (text: string) => void
    onEnd: (text: string) => void
    onError?: () => void
}

export type CharacterTaskStage =
    | { kind: 'handoff' }
    | { kind: 'core' }
    | { kind: 'alternate'; index: number; total: number }

type CharacterTaskCallbacks = {
    alternateGreetings?: string[]
    onSession?: (session: CharacterTaskSession) => void
    onStage?: (stage: CharacterTaskStage) => void
    onRawData?: (text: string) => void
    onData?: (text: string) => void
    onCoreEnd?: (draft: CharacterDraft) => void
    onAlternateGreetingData?: (index: number, text: string) => void
    onAlternateGreetingEnd?: (index: number, text: string) => void
    onError?: (error: unknown, raw?: string) => void
}

type CharacterDraftGenerationParams = CharacterTaskCallbacks & {
    mode: 'new' | 'fork'
    userPrompt: string
    sourceDraft?: CharacterDraft
    sourceCard?: NonNullable<CharacterCardData>
    session?: CharacterTaskSession
    referenceImage?: CharacterReferenceImage
    onImageDelivery?: (delivered: boolean) => void
    onEnd: (
        draft: CharacterDraft,
        raw: string,
        sessionMessages: ChatEntry[],
        alternateGreetings: string[]
    ) => void
}

type CharacterDraftRevisionParams = CharacterTaskCallbacks & {
    draft: CharacterDraft
    instruction: string
    sourceCard?: NonNullable<CharacterCardData>
    session?: CharacterTaskSession
    onEnd: (
        updates: Partial<CharacterDraft>,
        raw: string,
        sessionMessages: ChatEntry[],
        alternateGreetings: string[]
    ) => void
}

export type CharacterTaskSession = {
    messages: ChatEntry[]
    draft: CharacterDraft
    // Greetings as last shown to the model; used to decide whether the card
    // must be re-attached on the next turn.
    greetings: string[]
    cardAttached: boolean
}

export async function generateGreetingDraft(params: GreetingGenerationParams) {
    if (useInference.getState().nowGenerating) {
        Logger.infoToast('Generation already in progress')
        return false
    }
    useInference.getState().startGenerating(-1)
    Logger.info(`Obtaining greeting generation response.`)
    await BackgroundService.start(() => greetingGenerationStream(params), {
        ...completionTaskOptions,
        taskTitle: 'Generating greeting...',
        taskDesc: 'ChatterUI is generating an alternate greeting',
    })
    return true
}

export async function generateCharacterDraft(params: CharacterDraftGenerationParams) {
    if (useInference.getState().nowGenerating) {
        Logger.infoToast('Generation already in progress')
        return false
    }
    useInference.getState().startGenerating(-1)
    useInference.getState().setAbort(() => useInference.getState().stopGenerating())
    Logger.info(`Obtaining character generation response.`)
    try {
        await BackgroundService.start(() => characterDraftGenerationStream(params), {
            ...completionTaskOptions,
            taskTitle: 'Generating character...',
            taskDesc: 'ChatterUI is generating a character card draft',
        })
        return true
    } catch (error) {
        useInference.getState().stopGenerating()
        params.onError?.(error)
        return false
    }
}

export async function reviseCharacterDraft(params: CharacterDraftRevisionParams) {
    if (useInference.getState().nowGenerating) {
        Logger.infoToast('Generation already in progress')
        return false
    }
    useInference.getState().startGenerating(-1)
    useInference.getState().setAbort(() => useInference.getState().stopGenerating())
    Logger.info(`Obtaining character revision response.`)
    try {
        await BackgroundService.start(() => characterDraftRevisionStream(params), {
            ...completionTaskOptions,
            taskTitle: 'Revising character...',
            taskDesc: 'ChatterUI is revising a character card draft',
        })
        return true
    } catch (error) {
        useInference.getState().stopGenerating()
        params.onError?.(error)
        return false
    }
}

const setupGenerationCancellation = (stopGenerating: () => void) => {
    let abortRequest: (() => void) | undefined
    let cancelled = false
    let stopped = false
    const cancelListeners = new Set<() => void>()

    const stopOnce = () => {
        if (stopped) return
        stopped = true
        stopGenerating()
    }

    const cancel = () => {
        if (cancelled) return
        cancelled = true
        cancelListeners.forEach((listener) => listener())
        cancelListeners.clear()
        abortRequest?.()
        stopOnce()
    }

    useInference.getState().setAbort(cancel)

    return {
        didCancel: () => cancelled,
        setAbortRequest: (abort?: () => void) => {
            abortRequest = abort
            if (cancelled) abortRequest?.()
        },
        onCancel: (listener: () => void) => {
            if (cancelled) {
                listener()
                return () => {}
            }
            cancelListeners.add(listener)
            return () => cancelListeners.delete(listener)
        },
        stopOnce: stopOnce,
    }
}

async function impersonationStream() {
    const fields = await obtainFields()
    if (!useInference.getState().nowGenerating) return
    const cancellation = setupGenerationCancellation(() => useInference.getState().stopGenerating())
    if (!fields) {
        Logger.error('Impersonation Failed')
        cancellation.stopOnce()
        useChatInputTextStore.getState().cancelImpersonation()
        return
    }

    let output = ''
    let finished = false
    const userPrompt = useChatInputTextStore.getState().impersonationOutline ?? ''
    const smoothStream = createSmoothStreamer((text) => {
        if (cancellation.didCancel()) return
        output += text
        useChatInputTextStore
            .getState()
            .setText(pruneThinkingOutput(output, fields.instruct).trimStart())
    }, smoothStreamingFactor(fields.samplers))

    const finish = () => {
        if (finished || cancellation.didCancel()) return
        finished = true
        smoothStream.flush()
        if (isProviderErrorText(output)) {
            Logger.error(output.trim())
            Logger.errorToast('Impersonation request failed')
            useChatInputTextStore.getState().cancelImpersonation()
            return
        }
        useChatInputTextStore
            .getState()
            .setText(pruneThinkingOutput(output, fields.instruct).trim())
        Logger.infoToast('Impersonation ready')
    }

    fields.stopGenerating = () => {
        finish()
        cancellation.stopOnce()
    }
    fields.onError = () => {
        useChatInputTextStore.getState().cancelImpersonation()
    }
    fields.sillyTavernGenerationType = 'impersonate'

    applyRoleSwappedImpersonation(fields, userPrompt)
    fields.onData = (text) => {
        if (cancellation.didCancel()) return
        smoothStream.push(text)
    }
    fields.onEnd = finish

    const abort = await buildAndSendRequest(fields)
    cancellation.setAbortRequest(abort)
}

const isProviderErrorText = (text: string) => {
    const trimmed = text.trim()
    return (
        /^ScyllaProxy Error/i.test(trimmed) ||
        /^Status Code:\s*[45]\d\d/im.test(trimmed) ||
        /invalid request/i.test(trimmed)
    )
}

const createThinkingOutputPruner = (instruct: APIBuilderParams['instruct']) => {
    const thinkingFormats =
        instruct.format_mode === 'sillytavern_openai'
            ? normalizeChatterUIThinkingFormats(parseSillyTavernJSONFields(instruct).settings)
            : []
    const rules = [...buildThinkRules(thinkingFormats), ...buildUnclosedThinkRules(thinkingFormats)]
    return (text: string) =>
        rules.reduce((current, rule) => current.replace(rule.macro, rule.value), text)
}

const pruneThinkingOutput = (text: string, instruct: APIBuilderParams['instruct']) =>
    createThinkingOutputPruner(instruct)(text)

const CHARACTER_PREVIEW_INTERVAL_MS = 100

const createThrottledTextEmitter = (callback?: (text: string) => void) => {
    let pending: string | undefined
    let timer: ReturnType<typeof setTimeout> | undefined
    let lastEmittedAt = 0

    const emit = () => {
        timer = undefined
        if (pending === undefined) return
        const text = pending
        pending = undefined
        lastEmittedAt = Date.now()
        callback?.(text)
    }

    return {
        push: (text: string) => {
            if (!callback) return
            pending = text
            const delay = CHARACTER_PREVIEW_INTERVAL_MS - (Date.now() - lastEmittedAt)
            if (delay <= 0) emit()
            else if (!timer) timer = setTimeout(emit, delay)
        },
        flush: () => {
            if (timer) clearTimeout(timer)
            emit()
        },
        cancel: () => {
            if (timer) clearTimeout(timer)
            timer = undefined
            pending = undefined
        },
    }
}

const getExampleGreetings = (fields: APIBuilderParams) => {
    return (fields.character?.alternate_greetings ?? [])
        .map((item) => item.greeting.trim())
        .filter(Boolean)
        .slice(0, 2)
        .map((greeting, index) => `Alternate greeting ${index + 1}:\n${greeting}`)
        .join('\n\n')
}

const applyRoleSwappedImpersonation = (fields: APIBuilderParams, userPrompt: string) => {
    if (!fields.character || !fields.user) return
    const originalCharacter = fields.character
    const originalUser = fields.user
    const impersonationPrompt = buildImpersonationPrompt(
        fields.instruct,
        originalCharacter,
        originalUser,
        userPrompt
    )

    fields.character = originalUser
    fields.user = originalCharacter
    fields.cache = {
        ...fields.cache,
        characterCache: fields.cache.userCache,
        userCache: fields.cache.characterCache,
    }
    fields.instruct = buildRoleSwappedInstruct(
        fields,
        originalCharacter,
        originalUser,
        userPrompt,
        impersonationPrompt
    )
    fields.messages = fields.messages.map((message) => ({
        ...message,
        is_user: !message.is_user,
    }))

    const outline = userPrompt.trim()
    if (!outline) return

    fields.messages.push(
        getImpersonationOutlineCue(originalCharacter.name, originalUser.name, outline)
    )
}

const IMPERSONATION_PROMPT_IDENTIFIER = 'chatterui_impersonation_task'

const buildImpersonationPrompt = (
    instruct: APIBuilderParams['instruct'],
    originalCharacter: NonNullable<CharacterCardData>,
    originalUser: NonNullable<CharacterCardData>,
    userPrompt: string
) => {
    return replacePromptVariables(instruct.impersonation_prompt, {
        userPrompt: userPrompt.trim(),
        firstMessage: originalCharacter.first_mes,
        exampleGreetings: getExampleGreetings({
            character: originalCharacter,
        } as APIBuilderParams),
        character: originalCharacter,
        user: originalUser,
    }).trim()
}

const buildRoleSwappedInstruct = (
    fields: APIBuilderParams,
    originalCharacter: NonNullable<CharacterCardData>,
    originalUser: NonNullable<CharacterCardData>,
    userPrompt: string,
    impersonationPrompt: string
) => {
    const baseInstruct = Instructs.useInstruct.getState().data ?? fields.instruct
    const values = {
        userPrompt: userPrompt.trim(),
        firstMessage: originalUser.first_mes,
        exampleGreetings: getExampleGreetings(fields),
        character: originalUser,
        user: originalCharacter,
    }
    const instruct = {
        ...fields.instruct,
        system_prompt:
            impersonationPrompt || replacePromptVariables(baseInstruct.system_prompt, values),
        system_prefix: replacePromptVariables(baseInstruct.system_prefix, values),
        system_suffix: replacePromptVariables(baseInstruct.system_suffix, values),
        input_prefix: replacePromptVariables(baseInstruct.input_prefix, values),
        input_suffix: replacePromptVariables(baseInstruct.input_suffix, values),
        output_prefix: replacePromptVariables(baseInstruct.output_prefix, values),
        last_output_prefix: replacePromptVariables(baseInstruct.last_output_prefix, values),
        output_suffix: replacePromptVariables(baseInstruct.output_suffix, values),
        stop_sequence: replacePromptVariables(baseInstruct.stop_sequence, values),
    }

    if (instruct.format_mode !== 'sillytavern_openai' || !impersonationPrompt) return instruct

    const assistantImpersonationPrefill = getSillyTavernAssistantImpersonationPrefill(
        fields.instruct,
        originalCharacter,
        originalUser,
        userPrompt
    )
    return injectSillyTavernImpersonationPrompt(
        instruct,
        impersonationPrompt,
        assistantImpersonationPrefill
    )
}

const injectSillyTavernImpersonationPrompt = (
    instruct: APIBuilderParams['instruct'],
    impersonationPrompt: string,
    assistantImpersonationPrefill?: string
) => {
    const preset = parseSillyTavernJSONFields(instruct)
    const activeOrderId = getSillyTavernActiveOrderId(instruct, preset)
    const prefillInstruction = assistantImpersonationPrefill
        ? `\n\nAssistant impersonation prefill guidance:\n${assistantImpersonationPrefill}`
        : ''
    const settings = {
        ...preset.settings,
        assistant_prefill: '',
        assistant_impersonation: '',
    }
    const prompt: SillyTavernPrompt = {
        identifier: IMPERSONATION_PROMPT_IDENTIFIER,
        name: 'Impersonation Task',
        role: 'system',
        content: impersonationPrompt + prefillInstruction,
        system_prompt: true,
        marker: false,
        injection_position: 0,
        injection_depth: 0,
        injection_order: 100000,
        forbid_overrides: true,
        enabled: true,
        injection_trigger: [],
    }

    return {
        ...instruct,
        sillytavern_settings_json: JSON.stringify(settings),
        sillytavern_prompts_json: JSON.stringify([
            prompt,
            ...preset.prompts
                .filter((item) => item.identifier !== IMPERSONATION_PROMPT_IDENTIFIER)
                .map(sanitizeImpersonationPresetPrompt),
        ]),
        sillytavern_prompt_order_json: JSON.stringify(
            preset.prompt_order.map((profile) => {
                if (`${profile.character_id}` !== activeOrderId) return profile
                return {
                    ...profile,
                    order: [
                        { identifier: IMPERSONATION_PROMPT_IDENTIFIER, enabled: true },
                        ...profile.order.filter(
                            (entry) => entry.identifier !== IMPERSONATION_PROMPT_IDENTIFIER
                        ),
                    ],
                }
            })
        ),
        sillytavern_active_order_id: activeOrderId,
    }
}

const sanitizeImpersonationPresetPrompt = (prompt: SillyTavernPrompt): SillyTavernPrompt => {
    if (prompt.role !== 'assistant') return prompt
    return {
        ...prompt,
        role: 'system',
    }
}

const getSillyTavernAssistantImpersonationPrefill = (
    instruct: APIBuilderParams['instruct'],
    originalCharacter: NonNullable<CharacterCardData>,
    originalUser: NonNullable<CharacterCardData>,
    userPrompt: string
) => {
    const preset = parseSillyTavernJSONFields(instruct)
    const value = preset.settings.assistant_impersonation
    if (typeof value !== 'string' || !value.trim()) return undefined
    return replacePromptVariables(value, {
        userPrompt: userPrompt.trim(),
        firstMessage: originalCharacter.first_mes,
        exampleGreetings: getExampleGreetings({
            character: originalCharacter,
        } as APIBuilderParams),
        character: originalCharacter,
        user: originalUser,
    })
}

const getSillyTavernActiveOrderId = (
    instruct: APIBuilderParams['instruct'],
    preset: SillyTavernOpenAIPreset
) => {
    const activeProfile =
        preset.prompt_order.find(
            (profile) => `${profile.character_id}` === instruct.sillytavern_active_order_id
        ) ?? preset.prompt_order[0]
    return `${activeProfile?.character_id ?? instruct.sillytavern_active_order_id ?? ''}`
}

const getImpersonationOutlineCue = (characterName: string, userName: string, outline: string) => {
    const now = new Date()

    return {
        id: -1,
        chat_id: -1,
        name: characterName,
        is_user: true,
        order: 0,
        swipe_id: 0,
        swipes: [
            {
                id: -1,
                entry_id: -1,
                swipe: `${userName} should continue with this intent:\n${outline}`,
                send_date: now,
                gen_started: now,
                gen_finished: now,
                timings: null,
            },
        ],
        attachments: [],
    }
}

async function greetingGenerationStream({
    direction,
    onData,
    onEnd,
    onError,
}: GreetingGenerationParams) {
    const fields = await obtainFields({ requireChat: false })
    if (!useInference.getState().nowGenerating) return
    const cancellation = setupGenerationCancellation(() => useInference.getState().stopGenerating())
    if (!fields) {
        Logger.error('Greeting Generation Failed')
        cancellation.stopOnce()
        onError?.()
        return
    }

    let output = ''
    let finished = false
    let pruneOutput = (text: string) => text
    const finish = () => {
        if (finished || cancellation.didCancel()) return
        finished = true
        const greeting = pruneOutput(output).trim()
        onEnd(greeting)
        if (greeting) Logger.infoToast('Greeting ready')
    }

    fields.stopGenerating = () => {
        finish()
        cancellation.stopOnce()
    }
    await configurePersonaNeutralCharacterTask(fields)
    if (cancellation.didCancel()) return
    fields.includeLorebooks = false
    fields.sillyTavernGenerationType = 'quiet'
    const greetingTaskPrompt = buildGreetingGenerationPrompt(fields, direction)
    fields.standaloneTask = {
        systemPrompt: greetingTaskPrompt,
        excludedSillyTavernPromptIdentifiers: ['main', 'jailbreak', 'chatHistory'],
    }
    fields.instruct = {
        ...fields.instruct,
        system_prompt: greetingTaskPrompt,
        system_prompt_format: '{{system_prompt}}',
        system_prefix: '',
        system_suffix: '',
    }
    fields.messages = [getGreetingGenerationCue(fields, direction)]
    pruneOutput = createThinkingOutputPruner(fields.instruct)
    fields.onData = (text) => {
        if (cancellation.didCancel()) return
        output += text
        onData(pruneOutput(output).trimStart())
    }
    fields.onEnd = finish
    fields.onError = () => {
        finished = true
        onError?.()
    }

    const abort = await buildAndSendRequest(fields)
    cancellation.setAbortRequest(abort)
}

const runCharacterTaskRequest = (
    fields: APIBuilderParams,
    cancellation: CharacterTaskCancellation,
    {
        transformOutput,
        onRawData,
        onData,
    }: {
        transformOutput: (text: string) => string
        onRawData?: (text: string) => void
        onData?: (text: string) => void
    }
) =>
    new Promise<string | undefined>((resolve, reject) => {
        let output = ''
        let finished = false
        let unsubscribeCancel = () => {}
        const preview = createThrottledTextEmitter((raw) => {
            if (cancellation.didCancel()) return
            onRawData?.(raw)
            onData?.(transformOutput(raw))
        })

        const finish = () => {
            if (finished) return
            finished = true
            unsubscribeCancel()
            if (cancellation.didCancel()) {
                preview.cancel()
                resolve(undefined)
                return
            }
            preview.flush()
            resolve(output)
        }

        unsubscribeCancel = cancellation.onCancel(finish)
        fields.onData = (text) => {
            if (cancellation.didCancel()) return
            output += text
            preview.push(output)
        }
        fields.onEnd = finish
        fields.stopGenerating = finish
        fields.onError = (error) => {
            preview.cancel()
            if (finished) return
            finished = true
            unsubscribeCancel()
            reject(error)
        }

        buildAndSendRequest(fields)
            .then((abort) => cancellation.setAbortRequest(abort))
            .catch((error) => {
                preview.cancel()
                if (finished) return
                finished = true
                unsubscribeCancel()
                reject(error)
            })
    })

async function characterDraftGenerationStream(params: CharacterDraftGenerationParams) {
    const fields = await obtainFields({ requireChat: false, requireCharacter: false })
    if (!useInference.getState().nowGenerating) return
    const cancellation = setupGenerationCancellation(() => useInference.getState().stopGenerating())
    if (!fields) {
        Logger.error('Character Generation Failed')
        cancellation.stopOnce()
        params.onError?.('Failed to build request fields')
        return
    }
    let lastRaw = ''
    const handleRawData = (text: string) => {
        lastRaw = text
        params.onRawData?.(text)
    }

    try {
        await configureCharacterChatTaskFields(fields)
        if (cancellation.didCancel()) return
        let session = getReusableCharacterTaskSession(params.session)
        if (params.mode === 'fork' && !session) {
            params.onStage?.({ kind: 'handoff' })
            session = await generateCharacterTaskHandoff({
                fields: fields,
                cancellation: cancellation,
                draft: params.sourceDraft ?? emptyCharacterDraft(),
                onRawData: handleRawData,
            })
            if (!session || cancellation.didCancel()) return
            params.onSession?.(session)
        }

        params.onStage?.({ kind: 'core' })
        const completionType = fields.apiConfig.request.completionType
        const canDeliverImage =
            params.mode === 'new' &&
            !!params.referenceImage &&
            completionType.type === 'chatCompletions'
        if (params.referenceImage && !canDeliverImage) params.onImageDelivery?.(false)
        if (canDeliverImage) {
            fields.instruct = { ...fields.instruct, send_images: true }
            fields.apiConfig = {
                ...fields.apiConfig,
                request: {
                    ...fields.apiConfig.request,
                    completionType: { ...completionType, supportsImages: true },
                },
            }
        }
        fields.messages = createCharacterTaskMessages({
            userName: fields.user?.name || 'User',
            task: buildCharacterDraftPrompt(fields, params),
            taskType: params.mode === 'fork' ? 'fork' : 'generate',
            previousMessages: session?.messages,
            referenceImage: canDeliverImage ? params.referenceImage : undefined,
        })
        const pruneCoreOutput = createThinkingOutputPruner(fields.instruct)
        const coreOutput = await runCharacterTaskRequest(fields, cancellation, {
            transformOutput: (text) => pruneCoreOutput(text).trimStart(),
            onRawData: handleRawData,
            onData: params.onData,
        })
        if (coreOutput === undefined || cancellation.didCancel()) return
        if (canDeliverImage) params.onImageDelivery?.(true)

        const coreRaw = pruneCoreOutput(coreOutput).trim()
        if (isProviderErrorText(coreRaw)) throw new Error(coreRaw)
        const draft = parseCharacterDraftResponse(coreRaw)
        const sessionMessages = appendCharacterTaskResponse({
            messages: fields.messages,
            response: coreRaw,
        })
        params.onCoreEnd?.(draft)

        const alternateGreetings = await generateCharacterAlternateGreetings({
            fields: fields,
            cancellation: cancellation,
            draft: draft,
            sourceGreetings: params.alternateGreetings ?? [],
            instruction: params.userPrompt,
            mode: params.mode,
            callbacks: { ...params, onRawData: handleRawData },
        })
        if (!alternateGreetings || cancellation.didCancel()) return

        params.onEnd(draft, coreRaw, sessionMessages, alternateGreetings)
        Logger.infoToast('Character draft ready')
        cancellation.stopOnce()
    } catch (error) {
        if (cancellation.didCancel()) return
        Logger.error('Character generation failed: ' + error)
        Logger.errorToast('Could not generate character draft')
        cancellation.stopOnce()
        params.onError?.(error, lastRaw)
    }
}

async function characterDraftRevisionStream(params: CharacterDraftRevisionParams) {
    const fields = await obtainFields({ requireChat: false, requireCharacter: false })
    if (!useInference.getState().nowGenerating) return
    const cancellation = setupGenerationCancellation(() => useInference.getState().stopGenerating())
    if (!fields) {
        Logger.error('Character Revision Failed')
        cancellation.stopOnce()
        params.onError?.('Failed to build request fields')
        return
    }
    let lastRaw = ''
    const handleRawData = (text: string) => {
        lastRaw = text
        params.onRawData?.(text)
    }

    try {
        await configureCharacterChatTaskFields(fields)
        if (cancellation.didCancel()) return
        let session = getReusableCharacterTaskSession(params.session)
        if (!session) {
            params.onStage?.({ kind: 'handoff' })
            session = await generateCharacterTaskHandoff({
                fields: fields,
                cancellation: cancellation,
                draft: params.draft,
                onRawData: handleRawData,
            })
            if (!session || cancellation.didCancel()) return
            params.onSession?.(session)
        }

        params.onStage?.({ kind: 'core' })
        fields.messages = createCharacterTaskMessages({
            userName: fields.user?.name || 'User',
            task: buildCharacterRevisionPrompt(fields, {
                ...params,
                session: session,
            }),
            taskType: 'revise',
            previousMessages: session.messages,
        })
        const pruneCoreOutput = createThinkingOutputPruner(fields.instruct)
        let coreOutput = await runCharacterTaskRequest(fields, cancellation, {
            transformOutput: (text) => pruneCoreOutput(text).trimStart(),
            onRawData: handleRawData,
            onData: params.onData,
        })
        if (coreOutput === undefined || cancellation.didCancel()) return

        let coreRaw = pruneCoreOutput(coreOutput).trim()
        if (isProviderErrorText(coreRaw)) throw new Error(coreRaw)
        let revision = parseCharacterDraftRevisionResponse(coreRaw)

        const sourceGreetings = params.alternateGreetings ?? []

        // One corrective retry when the model dumps a full field into updates
        // instead of using find/replace edits. Full rewrites of substantial fields
        // are only allowed when the user's instruction explicitly asked for one.
        const allowFullRewrites = instructionRequestsRewrite(params.instruction)
        const lazyFields = detectLazyFieldUpdates(params.draft, revision.updates, {
            allowFullRewrites: allowFullRewrites,
        })
        if (lazyFields.length > 0) {
            Logger.warn(
                `Character revision: lazy full rewrite of ${lazyFields.join(', ')}; requesting targeted edits`
            )
            fields.messages = createCharacterTaskMessages({
                userName: fields.user?.name || 'User',
                task: buildLazyUpdateCorrection(lazyFields, params.draft),
                taskType: 'revise',
                previousMessages: appendCharacterTaskResponse({
                    messages: fields.messages,
                    response: coreRaw,
                }),
            })
            const retryOutput = await runCharacterTaskRequest(fields, cancellation, {
                transformOutput: (text) => pruneCoreOutput(text).trimStart(),
                onRawData: handleRawData,
                onData: params.onData,
            })
            if (retryOutput === undefined || cancellation.didCancel()) return
            const retryRaw = pruneCoreOutput(retryOutput).trim()
            let retrySucceeded = false
            try {
                if (isProviderErrorText(retryRaw)) throw new Error(retryRaw)
                const retryRevision = parseCharacterDraftRevisionResponse(retryRaw)
                const retryLazy = detectLazyFieldUpdates(params.draft, retryRevision.updates, {
                    allowFullRewrites: allowFullRewrites,
                })
                if (retryLazy.length > 0)
                    throw new Error('Retry still contained lazy full rewrites')
                // Dry-run the retry against the real card before accepting it. A
                // retry whose find text anchors on the model's own rewrite instead
                // of the card would otherwise fail after acceptance and kill the run.
                resolveCharacterRevision(params.draft, sourceGreetings, retryRevision)
                coreOutput = retryOutput
                coreRaw = retryRaw
                revision = retryRevision
                retrySucceeded = true
            } catch (error) {
                Logger.warn(`Character revision: corrective retry failed (${error})`)
            }
            if (!retrySucceeded) {
                // Never apply a paraphrased full-field dump: it silently mangles
                // exact content (codes, links, formatting) the user did not target.
                // Rejection also cancels greeting regeneration: legacy dumps carry
                // regenerate_greetings=true, and a rejected revision must not
                // cascade into rebuilding untouched greetings.
                const strippedUpdates = { ...revision.updates }
                for (const field of lazyFields)
                    delete strippedUpdates[field as keyof typeof strippedUpdates]
                revision = { ...revision, updates: strippedUpdates, regenerate_greetings: false }
                Logger.warnToast(
                    `AI tried to fully rewrite ${lazyFields.join(', ')}; those changes were rejected. Rephrase or apply that part manually.`
                )
            }
        }

        const resolved = resolveCharacterRevision(params.draft, sourceGreetings, revision)
        const failedOps = resolved.failedEdits.length + resolved.failedGreetingOps.length
        if (failedOps > 0)
            Logger.warn(
                `Character revision: ${failedOps} edit operation(s) did not match card text and were skipped`
            )
        const updates = resolved.updates
        const draft = { ...params.draft, ...updates }
        const sessionMessages = appendCharacterTaskResponse({
            messages: fields.messages,
            response: coreRaw,
        })
        params.onCoreEnd?.(draft)

        // Greeting handling: regeneration is strictly opt-in.
        // - greeting_ops already applied surgically above; no regeneration needed.
        // - regenerate_greetings true (explicit, or set by the legacy full-dump
        //   parser): full regen.
        // - omitted or false: greetings untouched. The prompt tells the model to
        //   omit the flag when greetings are unaffected, so omission must never
        //   trigger a rebuild.
        // Empty greeting slots always still get filled.
        const shouldRegenerate = revision.regenerate_greetings === true
        const needsFill = resolved.greetings.some((greeting) => !greeting.trim())

        const alternateGreetings =
            !shouldRegenerate && !needsFill
                ? resolved.greetings
                : await generateCharacterAlternateGreetings({
                      fields: fields,
                      cancellation: cancellation,
                      draft: draft,
                      sourceGreetings: resolved.greetings,
                      instruction: params.instruction,
                      mode: 'edit',
                      callbacks: { ...params, onRawData: handleRawData },
                  })
        if (!alternateGreetings || cancellation.didCancel()) return

        const anythingChanged =
            Object.keys(updates).length > 0 ||
            resolved.greetingsChanged ||
            alternateGreetings !== resolved.greetings
        params.onEnd(updates, coreRaw, sessionMessages, alternateGreetings)
        if (anythingChanged) Logger.infoToast('Character draft updated')
        else Logger.warnToast('No changes were applied')
        cancellation.stopOnce()
    } catch (error) {
        if (cancellation.didCancel()) return
        Logger.error('Character revision failed: ' + error)
        Logger.errorToast('Could not generate character revision')
        cancellation.stopOnce()
        params.onError?.(error, lastRaw)
    }
}

const replaceCharacterTaskPromptVariables = (
    prompt: string,
    values: Parameters<typeof replacePromptVariables>[1]
) => {
    const literalCharMacro = '__CHATTERUI_LITERAL_CHAR_MACRO__'
    const literalUserMacro = '__CHATTERUI_LITERAL_USER_MACRO__'
    return replacePromptVariables(
        prompt
            .replace(/\{\{char\}\}/gi, literalCharMacro)
            .replace(/\{\{user\}\}/gi, literalUserMacro),
        values
    )
        .replaceAll(literalCharMacro, '{{char}}')
        .replaceAll(literalUserMacro, '{{user}}')
}

const buildGreetingGenerationPrompt = (fields: APIBuilderParams, direction: string) => {
    const character = fields.character
    const user = fields.user
    if (!character || !user) return fields.instruct.greeting_generation_prompt
    const exampleGreetings = getExampleGreetings(fields)
    const requiredDirection = direction.trim()

    const taskPrompt = replaceCharacterTaskPromptVariables(
        fields.instruct.greeting_generation_prompt,
        {
            userPrompt: requiredDirection,
            firstMessage: character.first_mes,
            exampleGreetings: exampleGreetings,
            character: character,
            user: user,
        }
    )

    return [
        'Greeting Generation Task:',
        requiredDirection
            ? 'The generated greeting must visibly follow this required direction:'
            : 'No extra user direction was provided. Create a fitting alternate opening.',
        requiredDirection,
        '',
        `Character: ${character.name}`,
        `User: ${user.name}`,
        '',
        'Character Description:',
        character.description,
        '',
        'Personality:',
        character.personality,
        '',
        'Scenario:',
        character.scenario,
        '',
        'Character System Prompt:',
        character.system_prompt,
        '',
        'Creator Notes:',
        character.creator_notes,
        '',
        'Post-History Instructions:',
        character.post_history_instructions,
        '',
        'Main First Message:',
        character.first_mes,
        '',
        'Existing Alternate Greetings:',
        exampleGreetings || 'None',
        '',
        taskPrompt,
        '',
        requiredDirection
            ? 'Final requirement: include the required direction as an active part of the scene. Do not ignore it, only allude to it, or replace it with a generic greeting.'
            : '',
    ].join('\n')
}

const MAX_CHARACTER_TASK_SESSION_MESSAGES = 16

const getReusableCharacterTaskSession = (session?: CharacterTaskSession) => {
    if (!session || session.messages.length >= MAX_CHARACTER_TASK_SESSION_MESSAGES) return
    return session
}

const sameCharacterDraft = (a: CharacterDraft, b: CharacterDraft) =>
    JSON.stringify(a) === JSON.stringify(b)

const buildCharacterDraftPrompt = (
    fields: APIBuilderParams,
    { mode, userPrompt, sourceDraft, sourceCard }: CharacterDraftGenerationParams
) => {
    const user = fields.user ?? emptyGenerationCharacter()
    const sourceCharacter = sourceDraft
        ? characterFromDraft(sourceDraft)
        : emptyGenerationCharacter()
    const request =
        mode === 'fork'
            ? userPrompt.trim()
            : `hey, can u write me a character card for this?\n\n${userPrompt.trim()}`
    const taskPrompt = replaceCharacterTaskPromptVariables(
        fields.instruct.character_generation_prompt,
        {
            userPrompt: request,
            character: sourceCharacter,
            user: user,
        }
    )

    if (!sourceDraft) return taskPrompt.trim()

    return [
        serializeCharacterTaskCard({
            card: sourceCard,
            draft: sourceDraft,
        }),
        '',
        taskPrompt.trim(),
    ].join('\n')
}

const buildLazyUpdateCorrection = (lazyFields: string[], draft: CharacterDraft) =>
    [
        `Your last response used the forbidden full-field "updates" form for ${lazyFields.join(' and ')}.`,
        'Return field-scoped edit tools instead. Required shape:',
        '{"edits":{"description":[{"find":"exact current text","replace":"new text","all":false}]}}',
        'Copy every "find" string character-for-character from the CURRENT card text below, not from your previous reply. Keep each match as small as practical. Do not output "updates".',
        ...lazyFields.map((field) => {
            const value = draft[field as keyof CharacterDraft]
            return `Current ${field}:\n${typeof value === 'string' ? value : ''}`
        }),
        'Keep any valid greeting_ops or set_tags operation from the prior response. Return one valid JSON object and nothing else.',
    ].join('\n\n')

const sameGreetings = (a: string[], b: string[]) => JSON.stringify(a) === JSON.stringify(b)

const buildCharacterRevisionPrompt = (
    fields: APIBuilderParams,
    { draft, instruction, sourceCard, session, alternateGreetings }: CharacterDraftRevisionParams
) => {
    const user = fields.user ?? emptyGenerationCharacter()
    const taskPrompt = replaceCharacterTaskPromptVariables(
        fields.instruct.character_revision_prompt,
        {
            userPrompt: instruction.trim(),
            character: characterFromDraft(draft),
            user: user,
        }
    )

    const outputContract = buildCharacterRevisionOutputContract(instruction)
    const finalTaskPrompt = `${taskPrompt.trim()}\n\n${outputContract}`
    const greetings = alternateGreetings ?? []
    if (
        session?.cardAttached &&
        sameCharacterDraft(session.draft, draft) &&
        sameGreetings(session.greetings, greetings)
    ) {
        return finalTaskPrompt
    }

    return [
        // Greetings ride along so greeting_ops indices resolve against live text.
        serializeCharacterTaskCard({
            card: sourceCard,
            draft: draft,
            alternateGreetings: greetings,
        }),
        '',
        finalTaskPrompt,
    ].join('\n')
}

const configureStandaloneCharacterTask = (fields: APIBuilderParams) => {
    fields.includeLorebooks = false
    fields.sillyTavernGenerationType = 'quiet'
    fields.standaloneTask = {
        systemPrompt:
            'Complete the character-card task in the user messages. Follow the requested output format exactly and do not roleplay as the card character.',
        // Exclude the preset's roleplay writing-style prompts: a "write vivid full
        // prose" main prompt directly fights the patch-not-rewrite edit contract.
        excludedSillyTavernPromptIdentifiers: ['main', 'jailbreak', 'chatHistory'],
        preserveRoleplayMacros: true,
    }
}

const configurePersonaNeutralCharacterTask = async (fields: APIBuilderParams) => {
    const character = fields.character ?? emptyGenerationCharacter()
    const user = emptyGenerationUser()

    const activePersonaName = Characters.useUserStore.getState().card?.name.trim()
    fields.user = user
    fields.stopSequence = fields.stopSequence.filter(
        (sequence) => !activePersonaName || !sequence.includes(activePersonaName)
    )
    fields.instruct = Instructs.useInstruct.getState().replacedMacros({
        character: character,
        user: user,
    })
    const [characterCache, userCache, instructCache] = await Promise.all([
        buildCharacterTaskTokenCache(character, user.name, fields.tokenizer),
        buildCharacterTaskTokenCache(user, character.name, fields.tokenizer),
        buildCharacterTaskInstructCache(
            fields.instruct,
            character.name,
            user.name,
            fields.tokenizer
        ),
    ])
    fields.cache = {
        ...fields.cache,
        characterCache: characterCache,
        userCache: userCache,
        instructCache: instructCache,
    }
}

const configureCharacterChatTaskFields = async (fields: APIBuilderParams) => {
    fields.character = createCharacterTaskAuthor(emptyGenerationCharacter())
    await configurePersonaNeutralCharacterTask(fields)
    fields.apiValues = {
        ...fields.apiValues,
        prefill: '',
        firstMessage: '',
    }
    configureStandaloneCharacterTask(fields)
}

type CharacterTaskCancellation = ReturnType<typeof setupGenerationCancellation>

const configureCharacterAlternateGreetingFields = async (
    fields: APIBuilderParams,
    draft: CharacterDraft,
    completedGreetings: string[]
) => {
    const user = fields.user
    const character = {
        ...characterFromDraft(draft),
        alternate_greetings: completedGreetings.map((greeting, index) => ({
            id: -(index + 1),
            character_id: -1,
            greeting: greeting,
        })),
    }
    fields.character = character
    fields.instruct = Instructs.useInstruct.getState().replacedMacros({
        character: character,
        user: user,
    })
    fields.apiValues = {
        ...fields.apiValues,
        prefill: '',
        firstMessage: '',
    }
    configureStandaloneCharacterTask(fields)
    const [characterCache, userCache, instructCache] = await Promise.all([
        buildCharacterTaskTokenCache(character, user?.name ?? '', fields.tokenizer),
        user
            ? buildCharacterTaskTokenCache(user, character.name, fields.tokenizer)
            : Promise.resolve(emptyCharacterTokenCache(character.name)),
        buildCharacterTaskInstructCache(
            fields.instruct,
            character.name,
            user?.name ?? '',
            fields.tokenizer
        ),
    ])
    fields.cache = {
        ...fields.cache,
        characterCache: characterCache,
        userCache: userCache,
        instructCache: instructCache,
    }
}

const buildCharacterAlternateGreetingDirection = ({
    sourceGreeting,
    instruction,
    index,
    total,
    mode,
}: {
    sourceGreeting: string
    instruction: string
    index: number
    total: number
    mode: 'new' | 'fork' | 'edit'
}) => {
    const hasSource = sourceGreeting.trim().length > 0
    return [
        hasSource
            ? `${mode === 'fork' ? 'Rewrite' : 'Revise'} alternate greeting ${index + 1} of ${total} so it fits the updated character card.`
            : `Create alternate greeting ${index + 1} of ${total} for the new character card.`,
        instruction.trim() ? `Apply this character direction:\n${instruction.trim()}` : '',
        hasSource
            ? 'Preserve the distinct scene or premise of this alternate greeting unless the direction requires changing it.'
            : 'Use the requested greeting style. Compare against the first message and already completed alternates supplied in context; make this scene meaningfully distinct when distinct scenarios were requested.',
        hasSource ? `Original alternate greeting:\n${sourceGreeting}` : '',
        'Return only the greeting text. Do not return JSON, labels, analysis, or commentary.',
    ]
        .filter(Boolean)
        .join('\n\n')
}

const generateCharacterAlternateGreetings = async ({
    fields,
    cancellation,
    draft,
    sourceGreetings,
    instruction,
    mode,
    callbacks,
}: {
    fields: APIBuilderParams
    cancellation: CharacterTaskCancellation
    draft: CharacterDraft
    sourceGreetings: string[]
    instruction: string
    mode: 'new' | 'fork' | 'edit'
    callbacks: CharacterTaskCallbacks
}) => {
    const generated: string[] = []

    for (let index = 0; index < sourceGreetings.length; index++) {
        if (cancellation.didCancel()) return
        callbacks.onStage?.({ kind: 'alternate', index: index, total: sourceGreetings.length })
        await configureCharacterAlternateGreetingFields(fields, draft, generated)
        if (cancellation.didCancel()) return

        const direction = buildCharacterAlternateGreetingDirection({
            sourceGreeting: sourceGreetings[index],
            instruction: instruction,
            index: index,
            total: sourceGreetings.length,
            mode: mode,
        })
        const greetingTaskPrompt = buildGreetingGenerationPrompt(fields, direction)
        fields.standaloneTask = {
            systemPrompt: greetingTaskPrompt,
            excludedSillyTavernPromptIdentifiers: ['main', 'jailbreak', 'chatHistory'],
            preserveRoleplayMacros: true,
        }
        fields.instruct = {
            ...fields.instruct,
            system_prompt: greetingTaskPrompt,
            system_prompt_format: '{{system_prompt}}',
            system_prefix: '',
            system_suffix: '',
        }
        fields.messages = [getGreetingGenerationCue(fields, direction)]
        const pruneOutput = createThinkingOutputPruner(fields.instruct)
        const output = await runCharacterTaskRequest(fields, cancellation, {
            transformOutput: (text) => pruneOutput(text).trimStart(),
            onRawData: callbacks.onRawData,
            onData: (text) => callbacks.onAlternateGreetingData?.(index, text),
        })
        if (output === undefined || cancellation.didCancel()) return

        const greeting = pruneOutput(output).trim()
        if (!greeting) throw new Error(`Alternate greeting ${index + 1} returned no text`)
        if (isProviderErrorText(greeting)) throw new Error(greeting)
        generated.push(greeting)
        callbacks.onAlternateGreetingEnd?.(index, greeting)
    }

    return generated
}

const generateCharacterTaskHandoff = async ({
    fields,
    cancellation,
    draft,
    onRawData,
}: {
    fields: APIBuilderParams
    cancellation: CharacterTaskCancellation
    draft: CharacterDraft
    onRawData?: (text: string) => void
}): Promise<CharacterTaskSession | undefined> => {
    fields.messages = createCharacterTaskSetupMessages({
        userName: fields.user?.name || 'User',
    })
    const pruneOutput = createThinkingOutputPruner(fields.instruct)
    const output = await runCharacterTaskRequest(fields, cancellation, {
        transformOutput: (text) => pruneOutput(text).trimStart(),
        onRawData: onRawData,
    })
    if (output === undefined || cancellation.didCancel()) return

    const response = pruneOutput(output).trim()
    if (!response) throw new Error('The character task handoff returned no response')
    if (isProviderErrorText(response)) throw new Error(response)

    return {
        messages: appendCharacterTaskResponse({
            messages: fields.messages,
            response: response,
        }),
        draft: draft,
        greetings: [],
        cardAttached: false,
    }
}

const getGreetingGenerationCue = (fields: APIBuilderParams, direction: string) => {
    const now = new Date()
    const requiredDirection = direction.trim()
    return {
        id: -1,
        chat_id: -1,
        name: fields.user?.name || 'User',
        is_user: true,
        order: 0,
        swipe_id: 0,
        swipes: [
            {
                id: -1,
                entry_id: -1,
                swipe: requiredDirection
                    ? `Generate the alternate greeting now. It must follow this required direction: ${requiredDirection}\n\nOutput only the greeting message text.`
                    : 'Generate the alternate greeting now. Output only the greeting message text.',
                send_date: now,
                gen_started: now,
                gen_finished: now,
                timings: null,
            },
        ],
        attachments: [],
    }
}

async function chatInferenceStream(generationType = 'normal') {
    const fields = await obtainFields()
    const stop = () => Chats.useChatState.getState().stopGenerating()
    if (!fields) {
        Logger.error('Chat Inference Failed')
        stop()
        return
    }
    fields.sillyTavernGenerationType = generationType
    const insertText = (text: string) => {
        if (text === '<think>' || text === '</think>') {
            const currentBuffer = Chats.useChatState.getState().buffer.data
            if (currentBuffer.includes(text)) return
        }
        Chats.useChatState.getState().insertBuffer(text)
    }
    const smoothStream = createSmoothStreamer(insertText, smoothStreamingFactor(fields.samplers))
    fields.stopGenerating = () => {
        smoothStream.flush()
        stop()
    }
    fields.onData = (text) => {
        smoothStream.push(text)
    }
    fields.onEnd = async () => {
        smoothStream.flush()
        const chat = Chats.useChatState.getState().data
        if (!mmkv.getBoolean(AppSettings.AutoGenerateTitle) || !chat || chat?.name !== 'New Chat')
            return
        Logger.info('Generating Title')
        titleGeneratorStream(chat.id)
    }
    const abort = await buildAndSendRequest(fields)
    useInference.getState().setAbort(() => {
        Logger.debug('Running Abort')
        abort?.()
    })
}

// With streaming off the reply arrives whole; do not animate it as if it were streaming.
const smoothStreamingFactor = (samplers: Record<string, unknown>) =>
    samplers[SamplerID.STREAMING] === false ? 0 : samplers[SamplerID.SMOOTH_STREAMING]

const createSmoothStreamer = (
    onText: (text: string) => void,
    rawFactor: unknown
): { push: (text: string) => void; flush: () => void } => {
    const factor = typeof rawFactor === 'number' ? rawFactor : Number(rawFactor ?? 0)
    if (!Number.isFinite(factor) || factor <= 0) {
        return {
            push: onText,
            flush: () => {},
        }
    }

    let queue = ''
    let timer: ReturnType<typeof setTimeout> | undefined
    const delay = Math.round(10 + Math.min(10, factor) * 8)
    const chunkSize = Math.max(1, Math.round(12 - Math.min(10, factor)))

    const clearTimer = () => {
        if (!timer) return
        clearTimeout(timer)
        timer = undefined
    }

    const tick = () => {
        timer = undefined
        if (!queue) return

        const next = queue.slice(0, chunkSize)
        queue = queue.slice(next.length)
        onText(next)
        if (queue) schedule()
    }

    const schedule = () => {
        if (timer) return
        timer = setTimeout(tick, delay)
    }

    return {
        push: (text: string) => {
            queue += text
            schedule()
        },
        flush: () => {
            clearTimer()
            if (!queue) return
            onText(queue)
            queue = ''
        },
    }
}

const titleGeneratorStream = async (chatId: number) => {
    const fields = await obtainFields()
    if (!fields) {
        Logger.error('Title Generation Failed')
        return
    }
    fields.samplers.genamt = 50
    fields.samplers.reasoning_max_tokens = 0
    fields.samplers.reasoning_effort = 'disabled'
    fields.includeLorebooks = false
    fields.sillyTavernGenerationType = 'quiet'
    const pruneOutput = createThinkingOutputPruner(fields.instruct)
    let output = ''
    fields.onData = (text) => {
        output += text
    }
    fields.onEnd = () => {
        const title = pruneOutput(output).trim()
        Logger.debug('Autogenerated Name: ' + title)
        if (title)
            Chats.useChatState.getState().renameChat(
                chatId,
                title
                    .substring(0, 50)
                    .trim()
                    .replace(/["'.]/g, '')
                    .replace(/\b\w/g, (char) => char.toUpperCase())
            )
        else Logger.warn('Autogenerated name was blank.')
    }
    const entry = {
        id: -1,
        chat_id: -1,
        name: '',
        is_user: true,
        order: 0,
        swipe_id: 0,
        swipes: [
            {
                id: -1,
                entry_id: -1,
                swipe: 'Generate a short 2-4 word title for this chat. Only Respond with the title and nothing else.',
                send_date: new Date(),
                gen_started: new Date(),
                gen_finished: new Date(),
                timings: null,
            },
        ],
        attachments: [],
    }
    fields.messages.push(entry)

    await buildAndSendRequest(fields)
}

/**
 * Summarizes `range` with the user's summarizer prompt through the current connection.
 * Never runs on its own; the summary panel calls this.
 */
export async function generateSummary({
    chatId,
    range,
    onData,
    onEnd,
    onError,
}: {
    chatId: number
    range: ChatEntry[]
    onData?: (text: string) => void
    onEnd: (summary: string) => void
    onError?: () => void
}) {
    const fields = await obtainFields()
    if (!fields || range.length === 0) {
        onError?.()
        return
    }
    const settings = Summaries.useSettingsStore.getState()
    const transcript = range
        .map((entry) => `${entry.name}: ${entry.swipes[entry.swipe_id]?.swipe ?? ''}`)
        .join('\n\n')
    fields.samplers.genamt = settings.maxOutputTokens
    fields.includeLorebooks = false
    fields.sillyTavernGenerationType = 'quiet'
    fields.chatId = chatId
    fields.standaloneTask = {
        systemPrompt: replaceMacros(settings.prompt),
        excludedSillyTavernPromptIdentifiers: ['jailbreak', 'chatHistory'],
    }
    fields.messages = [
        {
            id: -1,
            chat_id: -1,
            name: '',
            is_user: true,
            order: 0,
            swipe_id: 0,
            swipes: [
                {
                    id: -1,
                    entry_id: -1,
                    swipe: `Conversation to summarize:\n\n${transcript}`,
                    send_date: new Date(),
                    gen_started: new Date(),
                    gen_finished: new Date(),
                    timings: null,
                },
            ],
            attachments: [],
        },
    ]
    const pruneOutput = createThinkingOutputPruner(fields.instruct)
    let output = ''
    fields.onData = (text) => {
        output += text
        onData?.(pruneOutput(output).trim())
    }
    fields.onEnd = () => {
        const summary = pruneOutput(output).trim()
        if (summary) onEnd(summary)
        else {
            Logger.errorToast('Summary came back empty')
            onError?.()
        }
    }
    fields.onError = () => onError?.()
    const abort = await buildAndSendRequest(fields)
    return abort
}

const getModelContextLength = (config: APIConfiguration, values: APIValues): number | undefined => {
    const keys = config.model.contextSizeParser.split('.')
    const result = keys.reduce((acc, key) => acc?.[key], values.model)
    return Number.isInteger(result) ? result : undefined
}

// This is the 'big orchestrator' which compiles fields from
// the whole app to send inference requests
async function obtainFields({
    requireChat = true,
    requireCharacter = true,
}: { requireChat?: boolean; requireCharacter?: boolean } = {}): Promise<APIBuilderParams | void> {
    try {
        const userState = Characters.useUserStore.getState()
        const characterState = Characters.useCharacterStore.getState()
        const chatState = Chats.useChatState.getState()
        const apiState = APIManager.useConnectionsStore.getState()
        const instructState = Instructs.useInstruct.getState()

        const userCard = userState.card
        if (!userCard) {
            Logger.errorToast('No loaded user')
            return
        }

        const characterCard = characterState.card
        if (!characterCard && requireCharacter) {
            Logger.errorToast('No loaded character')
            return
        }
        const effectiveCharacterCard = characterCard ?? emptyGenerationCharacter()
        const messages = chatState.data?.messages ?? []
        if (!messages) {
            Logger.errorToast('No chat character')
            return
        }
        if (requireChat && !chatState.data?.messages) {
            Logger.errorToast('No chat character')
            return
        }

        const storedAPIValues = apiState.values.find(
            (item, index) => index === apiState.activeIndex
        )
        // Fix up base URLs saved before endpoint normalization existed (e.g. ".../v1").
        const apiValues = storedAPIValues && normalizeEndpoint(storedAPIValues)
        if (!apiValues) {
            Logger.warnToast(`No Active API`)
            return
        }

        const configs = apiState.getTemplates().filter((item) => item.name === apiValues.configName)

        const apiConfig = configs[0]
        if (!apiConfig) {
            Logger.errorToast(`Configuration "${apiValues?.configName}" not found`)
            return
        }
        const samplers = SamplersManager.getCurrentSampler(instructState.data?.paired_sampler_name)
        const tokenizer = Tokenizer.getTokenizer()
        const modelLengthField = getModelContextLength(apiConfig, apiValues)
        const instructLength = samplers.max_length as number
        const modelLength = modelLengthField ?? (instructLength as number)
        const contextWindow = apiConfig.model.useModelContextLength
            ? Math.min(modelLength, instructLength)
            : instructLength
        const requestedOutput = Math.max(0, Number(samplers.genamt) || 0)
        const contextSafetyMargin = Math.max(32, Math.ceil(contextWindow * 0.01))
        const length = Math.max(0, contextWindow - requestedOutput - contextSafetyMargin)

        let stopSequence = instructState.getStopSequence()
        const stopSequenceLimit = apiConfig.request.stopSequenceLimit
        if (stopSequenceLimit && stopSequence?.length > stopSequenceLimit) {
            stopSequence = stopSequence.slice(0, stopSequenceLimit)
            Logger.warn('Stop sequence length exceeds defined stopSequenceLimit')
        }
        return {
            apiConfig: Object.assign({}, apiConfig),
            apiValues: Object.assign({}, apiValues),
            onData: () => {},
            onEnd: () => {},
            instruct: instructState.replacedMacros(),
            samplers: Object.assign({}, samplers),
            character: Object.assign({}, effectiveCharacterCard),
            user: Object.assign({}, userCard),
            messages: [...messages],
            chatId: requireChat ? chatState.data?.id : undefined,
            stopSequence: stopSequence,
            stopGenerating: () => {},
            chatTokenizer: async (entry, index) => {
                // IMPORTANT - we use -1 for dummy entries
                if (entry.id === -1 || !requireChat)
                    return await tokenizer(entry.swipes[0]?.swipe ?? '')
                return await chatState.getTokenCount(index)
            },
            tokenizer: tokenizer,
            maxLength: length,
            cache: {
                userCache: await userState.getCache(effectiveCharacterCard.name),
                characterCache: characterCard
                    ? await characterState.getCache(userCard.name)
                    : emptyCharacterTokenCache(userCard.name),
                instructCache: await instructState.getCache(
                    effectiveCharacterCard.name,
                    userCard.name
                ),
            },
        }
    } catch (e) {
        Logger.stackTrace(e)
        Logger.errorToast('Failed to orchestrate request build: ' + e)
    }
}

const emptyCharacterTokenCache = (otherName: string) => ({
    otherName: otherName,
    description_length: 0,
    examples_length: 0,
    personality_length: 0,
    scenario_length: 0,
    system_prompt_length: 0,
})

const characterFromDraft = (draft: CharacterDraft): NonNullable<CharacterCardData> => ({
    ...emptyGenerationCharacter(),
    name: draft.name,
    description: draft.description,
    first_mes: draft.first_mes,
    mes_example: draft.mes_example,
    creator_notes: draft.creator_notes,
    system_prompt: draft.system_prompt,
    scenario: draft.scenario,
    personality: draft.personality,
    post_history_instructions: draft.post_history_instructions,
})

const buildCharacterTaskTokenCache = async (
    card: NonNullable<CharacterCardData>,
    otherName: string,
    tokenizer: APIBuilderParams['tokenizer']
) => ({
    otherName: otherName,
    description_length: await tokenizer(card.description),
    examples_length: await tokenizer(card.mes_example),
    personality_length: await tokenizer(card.personality),
    scenario_length: await tokenizer(card.scenario),
    system_prompt_length: await tokenizer(card.system_prompt),
})

const buildCharacterTaskInstructCache = async (
    instruct: APIBuilderParams['instruct'],
    characterName: string,
    userName: string,
    tokenizer: APIBuilderParams['tokenizer']
) => ({
    charName: characterName,
    userName: userName,
    system_prompt_length: await tokenizer(instruct.system_prompt),
    system_prefix_length: await tokenizer(instruct.system_prefix),
    system_suffix_length: await tokenizer(instruct.system_suffix),
    input_prefix_length: await tokenizer(instruct.input_prefix),
    input_suffix_length: await tokenizer(instruct.input_suffix),
    output_prefix_length: await tokenizer(instruct.output_prefix),
    last_output_prefix_length: await tokenizer(instruct.last_output_prefix),
    output_suffix_length: await tokenizer(instruct.output_suffix),
    user_alignment_message_length: await tokenizer(instruct.user_alignment_message),
})

const emptyGenerationUser = (): NonNullable<CharacterCardData> => ({
    ...emptyGenerationCharacter(),
    type: 'user',
    name: '{{user}}',
    profile_name: '',
})

const emptyGenerationCharacter = (): NonNullable<CharacterCardData> =>
    ({
        id: -1,
        type: 'character',
        name: 'Character Generator',
        profile_name: '',
        description: '',
        first_mes: '',
        mes_example: '',
        creator_notes: '',
        system_prompt: '',
        system_prompt_override_enabled: true,
        scenario: '',
        personality: '',
        post_history_instructions: '',
        image_id: -1,
        creator: '',
        character_version: '',
        favorite: false,
        last_modified: Date.now(),
        background_image: null,
        tags: [],
        alternate_greetings: [],
    }) as NonNullable<CharacterCardData>
