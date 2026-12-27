import { SillyTavernPrompt } from '@lib/utils/SillyTavernPreset'

export const PROMPT_ROW_HEIGHT = 76
export const PROMPT_ROW_GAP = 8
export const PROMPT_ROW_DRAG_HEIGHT = PROMPT_ROW_HEIGHT + PROMPT_ROW_GAP

export const sillyTavernHelperPromptFields = [
    { key: 'impersonation_prompt', label: 'Impersonation Prompt', lines: 4 },
    { key: 'continue_nudge_prompt', label: 'Continue Nudge Prompt', lines: 4 },
    { key: 'assistant_prefill', label: 'Assistant Prefill', lines: 3 },
    { key: 'assistant_impersonation', label: 'Assistant Impersonation', lines: 3 },
    { key: 'continue_prefill', label: 'Continue Prefill', lines: 3 },
    { key: 'continue_postfix', label: 'Continue Postfix', lines: 3 },
    { key: 'new_chat_prompt', label: 'New Chat Prompt', lines: 4 },
    { key: 'new_group_chat_prompt', label: 'New Group Chat Prompt', lines: 4 },
    { key: 'new_example_chat_prompt', label: 'New Example Chat Prompt', lines: 4 },
    { key: 'group_nudge_prompt', label: 'Group Nudge Prompt', lines: 4 },
]

export const sillyTavernFormatFields = [
    { key: 'wi_format', label: 'World Info Format', lines: 3 },
    { key: 'scenario_format', label: 'Scenario Format', lines: 3 },
    { key: 'personality_format', label: 'Personality Format', lines: 3 },
]

export const sillyTavernBooleanFields = [
    { key: 'squash_system_messages', label: 'Squash System Messages' },
    { key: 'use_sysprompt', label: 'Use System Prompt' },
    { key: 'send_if_empty', label: 'Send If Empty' },
    { key: 'stream_openai', label: 'Streaming' },
    { key: 'show_thoughts', label: 'Show Thoughts' },
    { key: 'function_calling', label: 'Function Calling' },
    { key: 'enable_web_search', label: 'Enable Web Search' },
    { key: 'request_images', label: 'Request Images' },
]

export type PresetChoiceOption = {
    label: string
    value: string | number | boolean
}

export const presetChoiceFields: {
    key: string
    label: string
    options: PresetChoiceOption[]
}[] = [
    {
        key: 'custom_prompt_post_processing',
        label: 'Prompt Post-Processing',
        options: [
            { label: 'None', value: '' },
            { label: 'Merge', value: 'merge' },
            { label: 'Merge + Tools', value: 'merge_tools' },
            { label: 'Semi-strict', value: 'semi' },
            { label: 'Semi-strict + Tools', value: 'semi_tools' },
            { label: 'Strict', value: 'strict' },
            { label: 'Strict + Tools', value: 'strict_tools' },
            { label: 'Single User Message', value: 'single' },
        ],
    },
    {
        key: 'chatterui_final_message',
        label: 'Final Message',
        options: [
            { label: 'Assistant Prefill', value: '' },
            { label: 'No Prefill', value: 'no_prefill' },
            { label: 'Last User Message As Final', value: 'last_user' },
        ],
    },
    {
        key: 'chatterui_space_replacement',
        label: 'Space Replacement',
        options: [
            { label: 'Off', value: '' },
            { label: 'Braille Blank (U+2800)', value: 'braille' },
            { label: 'Non-breaking Space (U+00A0)', value: 'nbsp' },
            { label: 'Narrow NBSP (U+202F)', value: 'narrow_nbsp' },
            { label: 'Custom Character', value: 'custom' },
        ],
    },
    {
        key: 'names_behavior',
        label: 'Names Behavior',
        options: [
            { label: 'Mode 0', value: 0 },
            { label: 'Mode 1', value: 1 },
            { label: 'Mode 2', value: 2 },
            { label: 'Mode 3', value: 3 },
        ],
    },
    {
        key: 'media_inlining',
        label: 'Media Inlining',
        options: [
            { label: 'Disabled', value: 'disabled' },
            { label: 'Auto', value: 'auto' },
            { label: 'Base64', value: 'base64' },
            { label: 'URL', value: 'url' },
        ],
    },
    {
        key: 'reasoning_effort',
        label: 'Reasoning Effort',
        options: [
            { label: 'Disabled', value: 'disabled' },
            { label: 'Low', value: 'low' },
            { label: 'Medium', value: 'medium' },
            { label: 'High', value: 'high' },
            { label: 'Max', value: 'max' },
        ],
    },
    {
        key: 'verbosity',
        label: 'Verbosity',
        options: [
            { label: 'Low', value: 'low' },
            { label: 'Medium', value: 'medium' },
            { label: 'High', value: 'high' },
        ],
    },
    {
        key: 'tool_reasoning_mode',
        label: 'Tool Reasoning Mode',
        options: [
            { label: 'None', value: 'none' },
            { label: 'Auto', value: 'auto' },
            { label: 'Forced', value: 'forced' },
        ],
    },
    {
        key: 'request_image_aspect_ratio',
        label: 'Image Aspect Ratio',
        options: [
            { label: 'Square', value: '1:1' },
            { label: 'Portrait', value: '2:3' },
            { label: 'Landscape', value: '3:2' },
            { label: 'Wide', value: '16:9' },
            { label: 'Tall', value: '9:16' },
        ],
    },
    {
        key: 'request_image_resolution',
        label: 'Image Resolution',
        options: [
            { label: 'Low', value: 'low' },
            { label: 'Medium', value: 'medium' },
            { label: 'High', value: 'high' },
        ],
    },
]

export const presetNumberFields = [
    { key: 'inline_image_quality', label: 'Inline Image Quality' },
    { key: 'tool_call_recurse_limit', label: 'Tool Call Recurse Limit' },
]

export const getSettingString = (settings: Record<string, unknown>, key: string) => {
    const value = settings[key]
    if (value === undefined || value === null) return ''
    if (typeof value === 'string') return value
    return String(value)
}

export const getSettingBoolean = (settings: Record<string, unknown>, key: string) => {
    const value = settings[key]
    if (typeof value === 'boolean') return value
    if (typeof value === 'string') return value.toLowerCase() === 'true'
    return !!value
}

export const getSettingChoice = (
    settings: Record<string, unknown>,
    key: string,
    options: PresetChoiceOption[]
) => {
    const value = settings[key]
    const selected = options.find((option) => Object.is(option.value, value))
    if (selected) return { selected, options }
    if (value === undefined || value === null || value === '')
        return { selected: options[0], options: options }

    const current = {
        label: `Current: ${String(value)}`,
        value: value as string | number | boolean,
    }
    return { selected: current, options: [current, ...options] }
}

export const markerSourceLabels: Record<string, string> = {
    charDescription: 'Dynamic: character description',
    charPersonality: 'Dynamic: character personality',
    scenario: 'Dynamic: scenario',
    personaDescription: 'Dynamic: user persona description',
    worldInfoBefore: 'Dynamic: active lorebook entries',
    dialogueExamples: 'Dynamic: character example dialogue',
    chatHistory: 'Dynamic: chat history',
    worldInfoAfter: 'Static World Info (after) content',
}

export const getPromptPreview = (prompt: SillyTavernPrompt) => {
    const markerSource = markerSourceLabels[prompt.identifier]
    if (markerSource && !prompt.content?.trim()) return markerSource
    if (markerSource && prompt.marker) return markerSource
    return prompt.content?.trim() ?? ''
}

const choice = (key: string) => {
    const field = presetChoiceFields.find((item) => item.key === key)
    if (!field) throw new Error(`Unknown preset choice field: ${key}`)
    return field
}

type SettingRow =
    | { kind: 'toggle'; key: string; label: string; description?: string }
    | { kind: 'choice'; field: (typeof presetChoiceFields)[number]; description?: string }
    | { kind: 'text'; key: string; label: string; lines: number; description?: string }
    | { kind: 'number'; key: string; label: string }

// Settings ChatterUI reads, grouped by what they affect.
export const presetSettingGroups: { title: string; rows: SettingRow[] }[] = [
    {
        title: 'Response',
        rows: [
            { kind: 'toggle', key: 'stream_openai', label: 'Streaming' },
            { kind: 'choice', field: choice('reasoning_effort') },
            {
                kind: 'choice',
                field: choice('chatterui_final_message'),
                description: 'What the request ends with',
            },
            { kind: 'text', key: 'assistant_prefill', label: 'Assistant Prefill', lines: 3 },
        ],
    },
    {
        title: 'Message Handling',
        rows: [
            { kind: 'choice', field: choice('custom_prompt_post_processing') },
            { kind: 'toggle', key: 'squash_system_messages', label: 'Squash System Messages' },
            { kind: 'choice', field: choice('chatterui_space_replacement') },
        ],
    },
    {
        title: 'Impersonation',
        rows: [
            { kind: 'text', key: 'impersonation_prompt', label: 'Impersonation Prompt', lines: 4 },
            {
                kind: 'text',
                key: 'assistant_impersonation',
                label: 'Impersonation Prefill',
                lines: 3,
            },
        ],
    },
    {
        title: 'Formats',
        rows: [
            { kind: 'text', key: 'wi_format', label: 'World Info Format', lines: 3 },
            { kind: 'text', key: 'scenario_format', label: 'Scenario Format', lines: 3 },
            { kind: 'text', key: 'personality_format', label: 'Personality Format', lines: 3 },
        ],
    },
]

const usedKeys = new Set(
    presetSettingGroups.flatMap((group) =>
        group.rows.map((row) => (row.kind === 'choice' ? row.field.key : row.key))
    )
)

// SillyTavern fields ChatterUI ignores. Kept editable so presets round-trip on export.
export const unusedPresetRows: SettingRow[] = [
    ...sillyTavernHelperPromptFields
        .filter((field) => !usedKeys.has(field.key))
        .map((field) => ({ kind: 'text' as const, ...field })),
    ...sillyTavernBooleanFields
        .filter((field) => !usedKeys.has(field.key))
        .map((field) => ({ kind: 'toggle' as const, ...field })),
    ...presetChoiceFields
        .filter((field) => !usedKeys.has(field.key))
        .map((field) => ({ kind: 'choice' as const, field: field })),
    ...presetNumberFields.map((field) => ({ kind: 'number' as const, ...field })),
]

export type PresetSettingRow = SettingRow
