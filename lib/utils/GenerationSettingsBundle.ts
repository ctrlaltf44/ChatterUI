import { z } from 'zod'

import { AppSettings } from '@lib/constants/GlobalValues'
import { SamplerConfigData } from '@lib/constants/SamplerData'
import { RegexScript, useTextFilterStore } from '@lib/hooks/TextFilter'
import { defaultCharacterRevisionPrompt, Instructs, InstructType } from '@lib/state/Instructs'
import { Lorebooks } from '@lib/state/Lorebooks'
import { SamplerConfig, SamplersManager, fixSamplerConfig } from '@lib/state/SamplerState'
import { mmkv } from '@lib/storage/MMKV'

const promptPresetSchema = z.object({
    name: z.string().min(1),
    system_prompt: z.string(),
    system_prefix: z.string(),
    system_suffix: z.string(),
    input_prefix: z.string(),
    input_suffix: z.string(),
    output_suffix: z.string(),
    output_prefix: z.string(),
    stop_sequence: z.string(),
    activation_regex: z.string(),
    user_alignment_message: z.string(),
    wrap: z.boolean(),
    macro: z.boolean(),
    names: z.boolean(),
    names_force_groups: z.boolean(),
    timestamp: z.boolean(),
    examples: z.boolean(),
    format_type: z.number().int(),
    last_output_prefix: z.string(),
    scenario: z.boolean(),
    personality: z.boolean(),
    hide_think_tags: z.boolean(),
    use_common_stop: z.boolean(),
    send_images: z.boolean(),
    send_audio: z.boolean(),
    send_documents: z.boolean(),
    last_image_only: z.boolean(),
    system_prompt_format: z.string(),
    impersonation_prompt: z.string(),
    greeting_generation_prompt: z.string(),
    character_generation_prompt: z.string(),
    character_revision_prompt: z.string(),
    format_mode: z.string(),
    sillytavern_settings_json: z.string(),
    sillytavern_prompts_json: z.string(),
    sillytavern_prompt_order_json: z.string(),
    sillytavern_active_order_id: z.string(),
    paired_sampler_name: z.string(),
})

const regexScriptSchema = z.object({
    id: z.string(),
    name: z.string(),
    enabled: z.boolean(),
    find: z.string(),
    replace: z.string(),
    flags: z.string(),
    placements: z.array(z.enum(['display', 'prompt', 'user_input', 'assistant_output'])),
    trimStrings: z.array(z.string()),
    substituteMacros: z.boolean(),
    minDepth: z.number().optional(),
    maxDepth: z.number().optional(),
})

const samplerPresetSchema = z.object({
    name: z.string().min(1),
    data: z.record(z.unknown()),
})

export const generationSettingsBundleSchema = z.object({
    type: z.literal('chatterui-generation-settings'),
    version: z.literal(1),
    exportedAt: z.string(),
    promptPreset: promptPresetSchema,
    samplerPreset: samplerPresetSchema,
    regex: z.object({
        scripts: z.array(regexScriptSchema),
        sendFilteredText: z.boolean(),
    }),
    runtime: z.object({
        bypassContextLength: z.boolean(),
        lorebook: z.object({
            scanDepth: z.number(),
            minActivations: z.number(),
            minActivationsDepthMax: z.number(),
            contextBudgetPercent: z.number(),
            budgetCap: z.number(),
            includeNames: z.boolean(),
            recursiveScanning: z.boolean(),
            caseSensitive: z.boolean(),
            matchWholeWords: z.boolean(),
            maxRecursionSteps: z.number(),
        }),
    }),
})

export type GenerationSettingsBundle = z.infer<typeof generationSettingsBundleSchema>

const sensitiveSettingSegments = new Set([
    'api',
    'auth',
    'authorization',
    'cookie',
    'credential',
    'credentials',
    'endpoint',
    'host',
    'model',
    'organization',
    'password',
    'port',
    'project',
    'proxy',
    'secret',
    'server',
    'source',
    'url',
])

const isSensitiveSettingKey = (key: string) => {
    const normalized = key.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase()
    const segments = normalized.split(/[^a-z0-9]+/).filter(Boolean)
    if (segments.some((segment) => sensitiveSettingSegments.has(segment))) return true
    if (normalized === 'key' || normalized === 'token') return true
    return /(^|_)(access|bearer|oauth|refresh|session)_(key|token)(_|$)/.test(normalized)
}

const removeAPISettings = (value: unknown): unknown => {
    if (Array.isArray(value)) return value.map(removeAPISettings)
    if (!value || typeof value !== 'object') return value

    return Object.fromEntries(
        Object.entries(value)
            .filter(([key]) => !isSensitiveSettingKey(key))
            .map(([key, entry]) => [key, removeAPISettings(entry)])
    )
}

export const sanitizeSillyTavernSettings = (raw: string) => {
    try {
        return JSON.stringify(removeAPISettings(JSON.parse(raw)))
    } catch {
        return '{}'
    }
}

const withoutId = (instruct: InstructType) => {
    const { id, ...preset } = instruct
    return {
        ...preset,
        sillytavern_settings_json: sanitizeSillyTavernSettings(preset.sillytavern_settings_json),
    }
}

export const createGenerationSettingsBundle = (): GenerationSettingsBundle => {
    const promptPreset = Instructs.useInstruct.getState().data
    if (!promptPreset) throw new Error('No active prompt preset')

    const samplerState = SamplersManager.useSamplerStore.getState()
    const samplerPreset = samplerState.configList[samplerState.currentConfigIndex]
    if (!samplerPreset) throw new Error('No active sampler preset')

    const regexState = useTextFilterStore.getState()
    const lorebookState = Lorebooks.useSettingsStore.getState()
    return generationSettingsBundleSchema.parse({
        type: 'chatterui-generation-settings',
        version: 1,
        exportedAt: new Date().toISOString(),
        promptPreset: withoutId(promptPreset),
        samplerPreset: samplerPreset,
        regex: {
            scripts: regexState.scripts,
            sendFilteredText: regexState.sendFilteredText,
        },
        runtime: {
            bypassContextLength: mmkv.getBoolean(AppSettings.BypassContextLength) ?? false,
            lorebook: {
                scanDepth: lorebookState.scanDepth,
                minActivations: lorebookState.minActivations,
                minActivationsDepthMax: lorebookState.minActivationsDepthMax,
                contextBudgetPercent: lorebookState.contextBudgetPercent,
                budgetCap: lorebookState.budgetCap,
                includeNames: lorebookState.includeNames,
                recursiveScanning: lorebookState.recursiveScanning,
                caseSensitive: lorebookState.caseSensitive,
                matchWholeWords: lorebookState.matchWholeWords,
                maxRecursionSteps: lorebookState.maxRecursionSteps,
            },
        },
    })
}

export const parseGenerationSettingsBundle = (input: unknown): GenerationSettingsBundle => {
    return generationSettingsBundleSchema.parse(input)
}

const createUniqueName = (name: string, existingNames: string[]) => {
    if (!existingNames.includes(name)) return name

    const importedName = `${name} (Imported)`
    if (!existingNames.includes(importedName)) return importedName

    let suffix = 2
    while (existingNames.includes(`${name} (Imported ${suffix})`)) suffix++
    return `${name} (Imported ${suffix})`
}

export const importGenerationSettingsBundle = async (
    input: unknown
): Promise<{ promptPresetName: string; samplerPresetName: string }> => {
    const bundle = parseGenerationSettingsBundle(input)
    const samplerStore = SamplersManager.useSamplerStore.getState()
    const promptPresetList = (await Instructs.db.query.instructList()) ?? []

    const samplerPresetName = createUniqueName(
        bundle.samplerPreset.name,
        samplerStore.configList.map((preset) => preset.name)
    )
    const promptPresetName = createUniqueName(
        bundle.promptPreset.name,
        promptPresetList.map((preset) => preset.name)
    )

    const samplerPreset: SamplerConfig = {
        name: samplerPresetName,
        data: fixSamplerConfig({
            ...(bundle.samplerPreset.data as SamplerConfigData),
        }),
    }
    samplerStore.addSamplerConfig(samplerPreset)

    const promptPreset: InstructType = {
        ...(bundle.promptPreset as InstructType),
        name: promptPresetName,
        // Bundles exported before the edit-tool contract carry revision prompts
        // that cause full-card rewrites. Upgrade only this task prompt; all
        // roleplay prompts in the bundle are imported untouched.
        character_revision_prompt: bundle.promptPreset.character_revision_prompt.includes(
            '{"edits":{"description"'
        )
            ? bundle.promptPreset.character_revision_prompt
            : defaultCharacterRevisionPrompt,
        sillytavern_settings_json: sanitizeSillyTavernSettings(
            bundle.promptPreset.sillytavern_settings_json
        ),
        paired_sampler_name:
            bundle.promptPreset.format_mode === 'sillytavern_openai'
                ? samplerPresetName
                : bundle.promptPreset.paired_sampler_name,
    }
    const promptPresetId = await Instructs.db.mutate.createInstruct(promptPreset)
    await Instructs.useInstruct.getState().load(promptPresetId)

    const textFilterStore = useTextFilterStore.getState()
    textFilterStore.setScripts(bundle.regex.scripts as RegexScript[])
    textFilterStore.setSendFilteredText(bundle.regex.sendFilteredText)
    Lorebooks.useSettingsStore.getState().updateSettings(bundle.runtime.lorebook)
    mmkv.set(AppSettings.BypassContextLength, bundle.runtime.bypassContextLength)

    return {
        promptPresetName,
        samplerPresetName,
    }
}

/** Overwrites the active prompt and sampler presets in place (dev bridge). */
export const applyGenerationSettingsBundleInPlace = async (input: unknown) => {
    const bundle = parseGenerationSettingsBundle(input)
    const current = Instructs.useInstruct.getState().data
    if (!current?.id) throw new Error('No active saved prompt preset')
    const samplerStore = SamplersManager.useSamplerStore.getState()
    const currentSampler = samplerStore.configList[samplerStore.currentConfigIndex]
    if (!currentSampler) throw new Error('No active sampler preset')

    samplerStore.updateCurrentConfig({
        name: currentSampler.name,
        data: fixSamplerConfig({ ...(bundle.samplerPreset.data as SamplerConfigData) }),
    })

    const promptPreset: InstructType = {
        ...(bundle.promptPreset as InstructType),
        name: current.name,
        sillytavern_settings_json: sanitizeSillyTavernSettings(
            bundle.promptPreset.sillytavern_settings_json
        ),
        paired_sampler_name:
            bundle.promptPreset.format_mode === 'sillytavern_openai'
                ? currentSampler.name
                : bundle.promptPreset.paired_sampler_name,
    }
    await Instructs.db.mutate.updateInstruct(current.id, { ...promptPreset, id: current.id })
    await Instructs.useInstruct.getState().load(current.id)

    const textFilterStore = useTextFilterStore.getState()
    textFilterStore.setScripts(bundle.regex.scripts as RegexScript[])
    textFilterStore.setSendFilteredText(bundle.regex.sendFilteredText)
    Lorebooks.useSettingsStore.getState().updateSettings(bundle.runtime.lorebook)
    mmkv.set(AppSettings.BypassContextLength, bundle.runtime.bypassContextLength)

    return { promptPresetName: current.name, samplerPresetName: currentSampler.name }
}

export const getGenerationSettingsFilename = (promptPresetName: string) => {
    const safeName =
        promptPresetName
            .trim()
            .replace(/[^a-z0-9._-]+/gi, '_')
            .replace(/^_+|_+$/g, '') || 'generation'
    return `${safeName}-generation-settings.json`
}
