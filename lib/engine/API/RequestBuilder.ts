import merge from 'lodash.merge'

import { SamplerConfigData, SamplerID, Samplers } from '@lib/constants/SamplerData'
import { InstructType } from '@lib/state/Instructs'
import { getNestedValue } from '@lib/utils/Parsing'

import { APIConfiguration, APISampler, APIValues } from './APIBuilder.types'
import { Message } from './ContextBuilder'

export interface RequestBuilderParams {
    apiConfig: APIConfiguration
    apiValues: APIValues
    samplers: SamplerConfigData
    instruct: InstructType
    stopSequence: string[]
    prompt: string | Message[]
}

type SamplerField = {
    [x: string]: string | number | boolean | object
}

export const buildRequest = async ({
    apiConfig,
    apiValues,
    samplers,
    instruct,
    prompt,
    stopSequence,
}: RequestBuilderParams) => {
    const samplerFields = getSamplerFields(apiConfig, apiValues, samplers)
    const fields = await buildFields(apiConfig, apiValues, samplerFields, stopSequence, prompt)
    const modelOverride = getPresetModelOverride(instruct)
    if (modelOverride && typeof fields.model.model === 'string') {
        fields.model = { ...fields.model, model: modelOverride }
    }
    let request

    switch (apiConfig.payload.type) {
        case 'openai':
            request = await openAIRequest(fields)
            break
        case 'ollama':
            request = await ollamaRequest(fields)
            break
        case 'cohere':
            request = await cohereRequest(apiConfig, fields)
            break
        case 'horde':
            request = await hordeRequest(fields)
            break
        case 'claude':
            request = await claudeRequest(apiConfig, instruct, fields)
            break
        case 'custom':
            request = await customRequest(apiConfig, apiValues, fields, samplers, modelOverride)
            break
    }

    return applySillyTavernClaudeRequestParity(request, apiConfig, instruct)
}

const applySillyTavernClaudeRequestParity = (
    request: unknown,
    config: APIConfiguration,
    instruct: InstructType
) => {
    if (
        instruct.format_mode !== 'sillytavern_openai' ||
        config.payload.type !== 'openai' ||
        !request ||
        typeof request !== 'object' ||
        Array.isArray(request)
    ) {
        return request
    }

    const body = request as Record<string, unknown>
    if (typeof body.model !== 'string' || !/^claude-opus-4-7(?:$|[-:])/i.test(body.model)) {
        return request
    }

    if (body.max_tokens === undefined && body.max_completion_tokens !== undefined) {
        body.max_tokens = body.max_completion_tokens
    }

    delete body.max_completion_tokens
    delete body.reasoning
    delete body.reasoning_effort
    delete body.verbosity
    delete body.top_a
    delete body.top_k
    delete body.min_p
    delete body.repetition_penalty

    if (typeof body.seed === 'number' && body.seed < 0) delete body.seed

    return body
}

const openAIRequest = async ({ payloadFields, model, stop, prompt }: Field) => {
    return {
        ...payloadFields,
        ...model,
        ...stop,
        ...prompt,
    }
}

const ollamaRequest = async ({ payloadFields, model, stop, prompt }: Field) => {
    let keep_alive = 5
    if (payloadFields.keep_alive) {
        keep_alive = payloadFields.keep_alive as number
        delete payloadFields.keep_alive
    }

    return {
        options: {
            ...payloadFields,
            ...stop,
        },
        keep_alive: keep_alive + 'm',
        ...model,
        ...prompt,
        raw: true,
        stream: true,
    }
}

const cohereRequest = async (
    config: APIConfiguration,
    { payloadFields, model, stop, prompt }: Field
) => {
    if (config.request.completionType.type === 'textCompletions') {
        return
    }

    const seedObject = config.request.samplerFields.filter(
        (item) => item.samplerID === SamplerID.SEED
    )

    if (payloadFields?.[seedObject?.[0]?.externalName] === -1)
        delete payloadFields?.[seedObject?.[0]?.externalName]

    const promptData = prompt?.[config.request.promptKey]
    if (!promptData || typeof promptData === 'string') return

    const [preamble, ...history] = promptData
    const last = history.pop()
    return {
        ...payloadFields,
        ...stop,
        ...model,
        preamble: preamble.message,
        chat_history: history,
        [config.request.promptKey]: last?.message ?? '',
    }
}

const claudeRequest = async (
    config: APIConfiguration,
    instruct: InstructType,
    { payloadFields, model, stop, prompt }: Field
) => {
    const systemPrompt = instruct.system_prompt
    const systemRole =
        config.request.completionType.type === 'chatCompletions'
            ? config.request.completionType.systemRole
            : 'system'
    const userRole =
        config.request.completionType.type === 'chatCompletions'
            ? config.request.completionType.userRole
            : 'user'
    const assistantRole =
        config.request.completionType.type === 'chatCompletions'
            ? config.request.completionType.assistantRole
            : 'assistant'
    const contentName =
        config.request.completionType.type === 'chatCompletions'
            ? config.request.completionType.contentName
            : 'content'
    const promptObject = prompt?.[config.request.promptKey]
    const normalizedPrompt = Array.isArray(promptObject)
        ? normalizeClaudeMessages(promptObject, {
              systemRole,
              userRole,
              assistantRole,
              contentName,
          })
        : { systemMessages: [], messages: undefined }
    const finalPrompt = Array.isArray(promptObject)
        ? {
              [config.request.promptKey]: normalizedPrompt.messages,
          }
        : prompt
    return {
        system:
            normalizedPrompt.systemMessages.length > 0
                ? normalizedPrompt.systemMessages.join('\n')
                : systemPrompt,
        ...payloadFields,
        stream: true,
        ...model,
        ...stop,
        ...finalPrompt,
    }
}

const normalizeClaudeMessages = (
    messages: Message[],
    {
        systemRole,
        userRole,
        assistantRole,
        contentName,
    }: {
        systemRole: string
        userRole: string
        assistantRole: string
        contentName: string
    }
) => {
    const systemMessages: string[] = []
    const normalizedMessages: Message[] = []

    for (const message of messages) {
        const content = message[contentName]
        if (!content || (typeof content === 'string' && !content.trim())) continue

        if (message.role === systemRole) {
            const text = contentToText(content)
            if (text) systemMessages.push(text)
            continue
        }

        if (message.role !== userRole && message.role !== assistantRole) continue

        if (message.role === assistantRole && normalizedMessages.length === 0) {
            const text = contentToText(content)
            if (text) systemMessages.push(text)
            continue
        }

        const previous = normalizedMessages[normalizedMessages.length - 1]
        if (previous?.role === message.role) {
            previous[contentName] = mergeContent(previous[contentName], content)
            continue
        }

        normalizedMessages.push({ ...message, [contentName]: content })
    }

    return { systemMessages: systemMessages, messages: normalizedMessages }
}

const contentToText = (content: Message[string]) => {
    if (typeof content === 'string') return content.trim()
    if (!Array.isArray(content)) return ''
    return content
        .flatMap((item) => ('text' in item ? [item.text] : []))
        .join('\n')
        .trim()
}

const mergeContent = (previous: Message[string], next: Message[string]) => {
    if (typeof previous === 'string' && typeof next === 'string') return `${previous}\n${next}`
    if (Array.isArray(previous) && Array.isArray(next)) return [...previous, ...next]
    if (Array.isArray(previous) && typeof next === 'string')
        return [...previous, { type: 'text' as const, text: next }]
    if (typeof previous === 'string' && Array.isArray(next))
        return [{ type: 'text' as const, text: previous }, ...next]
    return previous
}

const hordeRequest = async ({ payloadFields, model, stop, prompt }: Field) => {
    return {
        params: {
            ...payloadFields,
            n: 1,
            frmtadsnsp: false,
            frmtrmblln: false,
            frmtrmspch: false,
            frmttriminc: true,
            ...stop,
        },
        ...prompt,
        trusted_workers: false,
        slow_workers: true,
        workers: [],
        worker_blacklist: false,
        models: model.model,
        dry_run: false,
    }
}

const customRequest = async (
    config: APIConfiguration,
    values: APIValues,
    { stop, prompt }: Field,
    sampler: SamplerConfigData,
    modelOverride = ''
) => {
    if (config.payload.type !== 'custom') return {}
    const modelName = modelOverride || getModelName(config, values)

    let responseBody = config.payload.customPayload
    const replaceJSONMacro = (macro: string, value: unknown) => {
        const serialized = JSON.stringify(value ?? '')
        responseBody = responseBody
            .replaceAll(`"${macro}"`, serialized)
            .replaceAll(macro, serialized)
    }

    replaceJSONMacro('{{generated_length}}', sampler[SamplerID.GENERATED_LENGTH])
    for (const item of config.request.samplerFields) {
        replaceJSONMacro(Samplers[item.samplerID].macro, sampler?.[item.samplerID])
    }
    replaceJSONMacro('{{stop}}', stop[config.request.stopKey] ?? [])
    replaceJSONMacro('{{prompt}}', prompt[config.request.promptKey])
    replaceJSONMacro('{{model}}', modelName)

    // Fail before transport rather than emitting malformed or non-object JSON.
    const parsed = JSON.parse(responseBody)
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        throw new Error('Custom payload must produce a JSON object')
    }
    return JSON.stringify(parsed)
}

type Field = Awaited<ReturnType<typeof buildFields>>

const buildFields = async (
    config: APIConfiguration,
    values: APIValues,
    payloadFields: SamplerField,
    stopSeq: string[],
    promptData: string | Message[]
) => {
    // Model Data
    const model = config.features.useModel
        ? {
              model: getModelName(config, values),
          }
        : {}
    // Stop Sequence
    const stop =
        config.request.useStop && stopSeq.length > 0 ? { [config.request.stopKey]: stopSeq } : {}

    // Seed Data
    const seedObject = config.request.samplerFields.filter(
        (item) => item.samplerID === SamplerID.SEED
    )

    if (seedObject[0] && config.request.removeSeedifNegative) {
        const seedValue = payloadFields?.[seedObject[0].externalName]
        if (typeof seedValue === 'number' && seedValue < 0) {
            delete payloadFields?.[seedObject[0].externalName]
        }
    }

    // Context Length
    const contextLengthObject = config.request.samplerFields.filter(
        (item) => item.samplerID === SamplerID.CONTEXT_LENGTH
    )

    const instructLengthField = payloadFields?.[contextLengthObject?.[0]?.externalName]
    if (instructLengthField) {
        delete payloadFields?.[contextLengthObject?.[0].externalName]
    }

    const modelLengthField = getModelContextLength(config, values)
    const instructLength =
        typeof instructLengthField === 'number' ? instructLengthField : (modelLengthField ?? 0)
    const modelLength = modelLengthField ?? instructLength
    const length = config.model.useModelContextLength
        ? Math.min(modelLength, instructLength)
        : instructLength

    const prompt = { [config.request.promptKey]: promptData }

    return { payloadFields, model, stop, prompt, length }
}

// SillyTavern preset setting: send this model name instead of the connection's model.
const getPresetModelOverride = (instruct: InstructType) => {
    if (instruct.format_mode !== 'sillytavern_openai') return ''
    try {
        const settings = JSON.parse(instruct.sillytavern_settings_json || '{}')
        const value = settings?.chatterui_model_override
        return typeof value === 'string' ? value.trim() : ''
    } catch {
        return ''
    }
}

const getModelName = (config: APIConfiguration, values: APIValues) => {
    let model = undefined
    if (config.features.multipleModels) {
        model = values.model.map((item: any) => getNestedValue(item, config.model.nameParser))
    } else {
        model = getNestedValue(values.model, config.model.nameParser)
    }
    return model
}

const getModelContextLength = (config: APIConfiguration, values: APIValues): number | undefined => {
    const keys = config.model.contextSizeParser.split('.')
    const result = keys.reduce((acc, key) => acc?.[key], values.model)
    return Number.isInteger(result) ? result : undefined
}

const getSamplerFields = (
    config: APIConfiguration,
    values: APIValues,
    samplers: SamplerConfigData
) => {
    let max_length = undefined
    if (config.model.useModelContextLength) {
        max_length = getModelContextLength(config, values)
    }

    const fields = config.request.samplerFields
        .map((item: APISampler): SamplerField => {
            const value = samplers[item.samplerID]
            const samplerItem = Samplers[item.samplerID]
            let cleanvalue: unknown = value
            if (typeof value === 'number')
                if (item.samplerID === 'max_length' && max_length) {
                    cleanvalue = Math.min(value, max_length)
                } else if (samplerItem.values.type === 'integer') cleanvalue = Math.floor(value)

            switch (item.samplerID) {
                case SamplerID.DRY_SEQUENCE_BREAK:
                    cleanvalue = parseStringList(value, ',', false)
                    break
                case SamplerID.BANNED_TOKENS:
                    cleanvalue = parseStringList(value, '\n')
                    break
                case SamplerID.SAMPLER_ORDER: {
                    const order = parseStringList(value, ',').map((v) => Number(v))
                    if (order.length === 0) return {}
                    // Invalid order is dropped so KoboldCPP falls back to its default.
                    if (order.some((v) => !Number.isInteger(v) || v < 0)) return {}
                    cleanvalue = order
                    break
                }
                case SamplerID.LOGIT_BIAS: {
                    if (typeof value !== 'string' || !value.trim()) return {}
                    try {
                        const parsed = JSON.parse(value)
                        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
                            throw new Error()
                        cleanvalue = parsed
                    } catch {
                        // Malformed JSON is dropped rather than sent as a string.
                        return {}
                    }
                    break
                }
            }

            if (item.samplerID === SamplerID.REASONING_EFFORT && cleanvalue === 'disabled') {
                return {}
            }
            if (
                (item.samplerID === SamplerID.REASONING_EFFORT ||
                    item.samplerID === SamplerID.REASONING_MAX_TOKENS) &&
                !cleanvalue
            ) {
                return {}
            }
            if (reasoning.includes(item.samplerID)) {
                return { reasoning: { [item.externalName]: cleanvalue as SamplerField[string] } }
            }
            return { [item.externalName]: cleanvalue as SamplerField[string] }
        })
        .reduce((acc, obj) => merge(acc, obj), {} as SamplerField)

    // CFG only does anything with a negative prompt. Without one, an off-default
    // scale just disables backend fast paths, so leave the field out.
    const negativePrompt = config.request.samplerFields.find(
        (item) => item.samplerID === SamplerID.NEGATIVE_PROMPT
    )
    const guidance = config.request.samplerFields.find(
        (item) => item.samplerID === SamplerID.GUIDANCE_SCALE
    )
    if (guidance && negativePrompt && !String(fields[negativePrompt.externalName] ?? '').trim()) {
        delete fields[guidance.externalName]
    }
    return fields
}

// Accepts either a JSON string array or a delimiter separated list. Empty entries are dropped.
const parseStringList = (value: unknown, delimiter: string, trim = true): string[] => {
    if (Array.isArray(value)) return value.map(String).filter((v) => v.length > 0)
    if (typeof value !== 'string') return []
    const trimmed = value.trim()
    if (trimmed.startsWith('[') && trimmed.endsWith(']')) {
        try {
            const parsed = JSON.parse(trimmed)
            if (Array.isArray(parsed)) return parsed.map(String).filter((v) => v.length > 0)
        } catch {}
    }
    return value
        .split(delimiter)
        .map((v) => (trim ? v.trim() : v))
        .filter((v) => v.length > 0)
}

const reasoning = [
    SamplerID.REASONING_EFFORT,
    SamplerID.REASONING_EXCLUDE,
    SamplerID.REASONING_MAX_TOKENS,
]
