import { randomUUID } from 'expo-crypto'
import { z } from 'zod'

import { defaultSamplerConfig, SamplerConfigData, SamplerID } from '@lib/constants/SamplerData'
import type { InstructType } from '@lib/state/Instructs'

export type SillyTavernPromptRole = 'system' | 'user' | 'assistant'

export type SillyTavernPrompt = {
    identifier: string
    name: string
    role?: SillyTavernPromptRole
    content?: string
    system_prompt?: boolean
    marker?: boolean
    enabled?: boolean
    injection_position?: number
    injection_depth?: number
    injection_order?: number
    forbid_overrides?: boolean
    extension?: boolean
    injection_trigger?: string[]
    position?: string | number
}

export type SillyTavernPromptOrderEntry = {
    identifier: string
    enabled: boolean
}

export type SillyTavernPromptOrderProfile = {
    character_id: string | number
    order: SillyTavernPromptOrderEntry[]
}

export type SillyTavernOpenAIPreset = {
    settings: Record<string, unknown>
    prompts: SillyTavernPrompt[]
    prompt_order: SillyTavernPromptOrderProfile[]
}

export type ChatterUIThinkingFormat = {
    id: string
    name: string
    enabled: boolean
    role: SillyTavernPromptRole
    content: string
    open_tag: string
    close_tag: string
    injection_position: number
    injection_depth: number
    injection_order: number
}

export const SILLYTAVERN_DEFAULT_MARKERS: SillyTavernPrompt[] = [
    {
        identifier: 'main',
        name: 'Main Prompt',
        role: 'system',
        content: '',
        system_prompt: true,
        marker: false,
    },
    {
        identifier: 'worldInfoBefore',
        name: 'World Info (before)',
        role: 'system',
        content: '',
        system_prompt: true,
        marker: true,
    },
    {
        identifier: 'worldInfoAfter',
        name: 'World Info (after)',
        role: 'system',
        content: '',
        system_prompt: true,
        marker: true,
    },
    {
        identifier: 'charDescription',
        name: 'Char Description',
        role: 'system',
        content: '',
        system_prompt: true,
        marker: true,
    },
    {
        identifier: 'charPersonality',
        name: 'Char Personality',
        role: 'system',
        content: '',
        system_prompt: true,
        marker: true,
    },
    {
        identifier: 'scenario',
        name: 'Scenario',
        role: 'system',
        content: '',
        system_prompt: true,
        marker: true,
    },
    {
        identifier: 'personaDescription',
        name: 'Persona Description',
        role: 'system',
        content: '',
        system_prompt: true,
        marker: true,
    },
    {
        identifier: 'dialogueExamples',
        name: 'Chat Examples',
        role: 'system',
        content: '',
        system_prompt: true,
        marker: true,
    },
    {
        identifier: 'chatHistory',
        name: 'Chat History',
        role: 'system',
        content: '',
        system_prompt: true,
        marker: true,
    },
    {
        identifier: 'jailbreak',
        name: 'Jailbreak',
        role: 'system',
        content: '',
        system_prompt: true,
        marker: false,
    },
    {
        identifier: 'nsfw',
        name: 'NSFW',
        role: 'system',
        content: '',
        system_prompt: true,
        marker: false,
    },
    {
        identifier: 'enhanceDefinitions',
        name: 'Enhance Definitions',
        role: 'system',
        content: '',
        system_prompt: true,
        marker: false,
    },
]

export const SILLYTAVERN_BUILT_IN_IDENTIFIERS = new Set(
    SILLYTAVERN_DEFAULT_MARKERS.map((prompt) => prompt.identifier)
)

const roleSchema = z.enum(['system', 'user', 'assistant']).catch('system')

const promptSchema = z
    .object({
        identifier: z
            .preprocess((value) => (typeof value === 'string' ? value.trim() : value), z.string())
            .optional(),
        name: z.string().catch('Prompt'),
        role: roleSchema.optional(),
        content: z.string().catch(''),
        system_prompt: z.boolean().optional(),
        marker: z.boolean().optional(),
        enabled: z.boolean().optional(),
        injection_position: z.coerce.number().catch(0),
        injection_depth: z.coerce.number().catch(4),
        injection_order: z.coerce.number().catch(100),
        forbid_overrides: z.boolean().optional(),
        extension: z.boolean().optional(),
        injection_trigger: z
            .unknown()
            .transform((value) =>
                Array.isArray(value)
                    ? value.filter((item): item is string => typeof item === 'string')
                    : []
            ),
        position: z.union([z.string(), z.number()]).optional(),
    })
    .passthrough()
    .transform((prompt) => ({
        ...prompt,
        identifier: prompt.identifier || randomUUID(),
        role: prompt.role ?? 'system',
    }))

const orderEntrySchema = z
    .object({
        identifier: z.coerce.string(),
        enabled: z.boolean().catch(true),
    })
    .passthrough()

const orderProfileSchema = z
    .object({
        character_id: z.union([z.string(), z.number()]).catch('100000'),
        order: z
            .unknown()
            .array()
            .catch([])
            .transform((entries) =>
                entries.flatMap((entry) => {
                    const parsed = orderEntrySchema.safeParse(entry)
                    return parsed.success ? [parsed.data] : []
                })
            ),
    })
    .passthrough()

const thinkingFormatSchema = z
    .object({
        id: z.string().catch(''),
        name: z.string().catch('Thinking Format'),
        enabled: z.boolean().catch(true),
        role: roleSchema.catch('system'),
        content: z.string().catch(''),
        open_tag: z.string().optional(),
        close_tag: z.string().optional(),
        injection_position: z.coerce.number().catch(0),
        injection_depth: z.coerce.number().catch(4),
        injection_order: z.coerce.number().catch(100),
    })
    .passthrough()
    .transform((format) => ({
        ...format,
        id: format.id || randomUUID(),
        ...normalizeThinkingTagPair(format),
    }))

const normalizeThinkingTagPair = (format: {
    content: string
    open_tag?: string
    close_tag?: string
}) => {
    const openTag = format.open_tag?.trim()
    const closeTag = format.close_tag?.trim()
    if (openTag && closeTag) {
        return {
            open_tag: openTag,
            close_tag: closeTag,
        }
    }

    const content = format.content.trim()
    const inputIndex = content.indexOf('{{input}}')
    if (inputIndex !== -1) {
        const before = content.slice(0, inputIndex).trim()
        const after = content.slice(inputIndex + '{{input}}'.length).trim()
        if (before && after) {
            return {
                open_tag: before,
                close_tag: after,
            }
        }
    }

    return {
        open_tag: openTag || '<think>',
        close_tag: closeTag || '</think>',
    }
}

export const parseSillyTavernOpenAIPreset = (raw: string): SillyTavernOpenAIPreset => {
    return normalizeSillyTavernPreset(JSON.parse(raw))
}

export const normalizeSillyTavernPreset = (input: unknown): SillyTavernOpenAIPreset => {
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
        throw new Error('Prompt preset must be a JSON object')
    }

    const root = input as Record<string, unknown>
    const data =
        root.data && typeof root.data === 'object' && !Array.isArray(root.data)
            ? (root.data as Record<string, unknown>)
            : root

    const promptsRaw = Array.isArray(data.prompts) ? data.prompts : []
    const orderRaw = Array.isArray(data.prompt_order) ? data.prompt_order : []

    if (!Array.isArray(data.prompts) || !Array.isArray(data.prompt_order)) {
        throw new Error('Prompt preset must include prompts and prompt_order arrays')
    }

    const settings = extractSettings(root, data)
    const prompts = mergeDefaultMarkers(
        promptsRaw.flatMap((prompt) => {
            const parsed = promptSchema.safeParse(prompt)
            return parsed.success ? [parsed.data as SillyTavernPrompt] : []
        })
    )
    const prompt_order = normalizePromptOrder(
        orderRaw.flatMap((profile) => {
            const parsed = orderProfileSchema.safeParse(profile)
            return parsed.success ? [parsed.data] : []
        }),
        prompts
    )

    return { settings, prompts, prompt_order }
}

export const selectDefaultOrderProfile = (order: SillyTavernPromptOrderProfile[]): string => {
    const custom = order.find((profile) => `${profile.character_id}` !== '100000')
    if (custom) return `${custom.character_id}`

    const global = order.find((profile) => `${profile.character_id}` === '100000')
    if (global) return `${global.character_id}`

    return order[0] ? `${order[0].character_id}` : ''
}

export const serializeSillyTavernPreset = (instruct: InstructType): string => {
    const settings = parseJSONObject(instruct.sillytavern_settings_json)
    const prompts = parseJSONArray(instruct.sillytavern_prompts_json)
    const promptOrder = parseJSONArray(instruct.sillytavern_prompt_order_json)
    return JSON.stringify(
        {
            ...settings,
            prompts: prompts,
            prompt_order: promptOrder,
        },
        null,
        2
    )
}

export const mapSillyTavernPresetToSamplerConfig = (
    preset: SillyTavernOpenAIPreset
): SamplerConfigData => {
    const data = { ...defaultSamplerConfig }
    const settings = preset.settings

    mapSamplerValue(data, settings, 'temperature', SamplerID.TEMPERATURE)
    mapSamplerValue(data, settings, 'top_p', SamplerID.TOP_P)
    mapSamplerValue(data, settings, 'top_k', SamplerID.TOP_K)
    mapSamplerValue(data, settings, 'top_a', SamplerID.TOP_A)
    mapSamplerValue(data, settings, 'min_p', SamplerID.MIN_P)
    mapSamplerValue(data, settings, 'repetition_penalty', SamplerID.REPETITION_PENALTY)
    mapSamplerValue(data, settings, 'presence_penalty', SamplerID.PRESENCE_PENALTY)
    mapSamplerValue(data, settings, 'frequency_penalty', SamplerID.FREQUENCY_PENALTY)
    mapSamplerValue(data, settings, 'openai_max_context', SamplerID.CONTEXT_LENGTH)
    mapSamplerValue(data, settings, 'openai_max_tokens', SamplerID.GENERATED_LENGTH)
    mapSamplerValue(data, settings, 'stream_openai', SamplerID.STREAMING)
    mapSamplerValue(data, settings, 'seed', SamplerID.SEED)

    const reasoningEffort = settings.reasoning_effort
    if (typeof reasoningEffort === 'string') {
        const effort = reasoningEffort === 'max' ? 'high' : reasoningEffort
        if (effort === 'disabled' || effort === 'low' || effort === 'medium' || effort === 'high') {
            data[SamplerID.REASONING_EFFORT] = effort
        }
    }

    return data
}

const withoutRemovedSettings = (settings: Record<string, unknown>) => {
    for (const key of removedSettings) delete settings[key]
    return settings
}

export const parseSillyTavernJSONFields = (instruct: InstructType): SillyTavernOpenAIPreset => ({
    settings: withoutRemovedSettings(parseJSONObject(instruct.sillytavern_settings_json)),
    prompts: parseJSONArray(instruct.sillytavern_prompts_json) as SillyTavernPrompt[],
    prompt_order: parseJSONArray(
        instruct.sillytavern_prompt_order_json
    ) as SillyTavernPromptOrderProfile[],
})

export const normalizeChatterUIThinkingFormats = (
    settings: Record<string, unknown>
): ChatterUIThinkingFormat[] => {
    const raw = settings.chatterui_thinking_formats
    if (!Array.isArray(raw)) return []
    return raw.flatMap((format) => {
        const parsed = thinkingFormatSchema.safeParse(format)
        return parsed.success ? [parsed.data] : []
    })
}

// Settings ChatterUI used to support and no longer reads; dropped on load so they do
// not linger in stored presets or exports.
const removedSettings = new Set(['chatterui_model_override'])

const extractSettings = (root: Record<string, unknown>, data: Record<string, unknown>) => {
    const settings: Record<string, unknown> = {}

    for (const [key, value] of Object.entries(root)) {
        if (key === 'prompts' || key === 'prompt_order' || key === 'data') continue
        if (removedSettings.has(key)) continue
        settings[key] = value
    }

    if (data !== root) {
        for (const [key, value] of Object.entries(data)) {
            if (key === 'prompts' || key === 'prompt_order') continue
            if (removedSettings.has(key)) continue
            settings[key] = value
        }
    }

    return settings
}

const mergeDefaultMarkers = (prompts: SillyTavernPrompt[]) => {
    const usedIdentifiers = new Set<string>()
    const normalized = prompts.map((prompt) => {
        let identifier = prompt.identifier
        while (usedIdentifiers.has(identifier)) identifier = randomUUID()
        usedIdentifiers.add(identifier)
        const defaults = SILLYTAVERN_DEFAULT_MARKERS.find((item) => item.identifier === identifier)
        return {
            ...(defaults ?? {}),
            ...prompt,
            identifier: identifier,
            role: prompt.role ?? defaults?.role ?? 'system',
            injection_position: prompt.injection_position ?? 0,
            injection_depth: prompt.injection_depth ?? 4,
            injection_order: prompt.injection_order ?? 100,
            injection_trigger: prompt.injection_trigger ?? [],
        }
    })

    for (const marker of SILLYTAVERN_DEFAULT_MARKERS) {
        if (usedIdentifiers.has(marker.identifier)) continue
        normalized.push({
            ...marker,
            role: marker.role ?? 'system',
            injection_position: marker.injection_position ?? 0,
            injection_depth: marker.injection_depth ?? 4,
            injection_order: marker.injection_order ?? 100,
            injection_trigger: [],
        })
    }

    return normalized
}

const normalizePromptOrder = (
    profiles: SillyTavernPromptOrderProfile[],
    prompts: SillyTavernPrompt[]
) => {
    const promptIds = prompts.map((prompt) => prompt.identifier)
    if (profiles.length === 0) {
        return [
            {
                character_id: 100000,
                order: promptIds.map((identifier) => ({
                    identifier: identifier,
                    enabled: true,
                })),
            },
        ]
    }

    return profiles.map((profile) => ({
        character_id: profile.character_id,
        order: profile.order.filter((entry) => promptIds.includes(entry.identifier)),
    }))
}

const mapSamplerValue = (
    data: SamplerConfigData,
    settings: Record<string, unknown>,
    field: string,
    samplerID: SamplerID
) => {
    const value = settings[field]
    if (value === undefined || value === null) return
    data[samplerID] = value as never
}

const parseJSONObject = (raw?: string) => {
    try {
        const data = JSON.parse(raw || '{}')
        if (data && typeof data === 'object' && !Array.isArray(data)) {
            return data as Record<string, unknown>
        }
    } catch {}
    return {}
}

const parseJSONArray = (raw?: string) => {
    try {
        const data = JSON.parse(raw || '[]')
        if (Array.isArray(data)) return data
    } catch {}
    return []
}

const SPACE_REPLACEMENT_CHARACTERS: Record<string, string> = {
    braille: '\u2800',
    nbsp: '\u00A0',
    narrow_nbsp: '\u202F',
}

// Character the model is told to use instead of ordinary spaces, or null when disabled.
export const getSpaceReplacementCharacter = (settings: Record<string, unknown>) => {
    const method = settings.chatterui_space_replacement
    if (typeof method !== 'string' || !method) return null
    if (method !== 'custom') return SPACE_REPLACEMENT_CHARACTERS[method] ?? null
    const custom = settings.chatterui_space_replacement_custom
    if (typeof custom !== 'string') return null
    const chars = [...custom.trim()]
    return chars.length === 1 && chars[0] !== ' ' ? chars[0] : null
}

export const getSpaceReplacementInstruction = (replacement: string) => {
    const code = `U+${replacement.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`
    return [
        `Response formatting requirement: replace EVERY ordinary space (U+0020) in your reply with this exact character: ${JSON.stringify(replacement)} (${code}).`,
        'Apply this consistently throughout the complete reply, including prose, dialogue, and spaces inside HTML or code. Preserve newlines, tabs, punctuation, and all other characters.',
        `The app converts ${code} back to ordinary spaces before displaying and saving your reply, so previous messages contain normal spaces; that does not change this requirement for your reply.`,
        'Do not explain or mention this formatting rule. Output only the requested reply using the specified space character.',
    ].join('\n')
}

export const getInstructSpaceReplacement = (instruct: InstructType) =>
    instruct.format_mode === 'sillytavern_openai'
        ? getSpaceReplacementCharacter(parseJSONObject(instruct.sillytavern_settings_json))
        : null
