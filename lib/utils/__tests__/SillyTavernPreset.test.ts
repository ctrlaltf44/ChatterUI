import { SamplerID } from '@lib/constants/SamplerData'

declare const describe: any
declare const test: any
declare const expect: any
declare const jest: any

jest.mock('expo-crypto', () => ({
    randomUUID: () => 'test-generated-id',
}))

const {
    mapSillyTavernPresetToSamplerConfig,
    normalizeSillyTavernPreset,
    normalizeChatterUIThinkingFormats,
    parseSillyTavernOpenAIPreset,
    selectDefaultOrderProfile,
} = require('../SillyTavernPreset') as typeof import('../SillyTavernPreset')

describe('SillyTavernPreset', () => {
    test('drops the removed model override setting', () => {
        const preset = normalizeSillyTavernPreset({
            chatterui_model_override: 'some-model',
            temperature: 1,
            prompts: [],
            prompt_order: [],
        })
        expect(preset.settings.chatterui_model_override).toBeUndefined()
        expect(preset.settings.temperature).toBe(1)
    })

    test('parses a serialized OpenAI preset', () => {
        const preset = parseSillyTavernOpenAIPreset(
            JSON.stringify({
                prompts: [{ identifier: 'main', name: 'Main', content: 'hello' }],
                prompt_order: [
                    {
                        character_id: 100000,
                        order: [{ identifier: 'main', enabled: true }],
                    },
                ],
            })
        )

        expect(preset.prompts.some((prompt) => prompt.identifier === 'main')).toBe(true)
        expect(preset.prompt_order).toHaveLength(1)
    })

    test('parses full OpenAI settings shape and preserves unknown fields', () => {
        const preset = normalizeSillyTavernPreset({
            temperature: 0.8,
            custom_field: { keep: true },
            prompts: [
                {
                    identifier: 'main',
                    name: 'Main',
                    role: 'assistant',
                    content: 'hello',
                    vendor_prompt_field: 'preserved',
                },
            ],
            prompt_order: [{ character_id: 100000, order: [{ identifier: 'main' }] }],
        })

        expect(preset.settings.custom_field).toEqual({ keep: true })
        expect(preset.prompts.find((prompt) => prompt.identifier === 'main')).toMatchObject({
            vendor_prompt_field: 'preserved',
            role: 'assistant',
        })
        expect(preset.prompts.some((prompt) => prompt.identifier === 'chatHistory')).toBe(true)
    })

    test('parses prompt-manager export shape', () => {
        const preset = normalizeSillyTavernPreset({
            version: 1,
            type: 'openai',
            data: {
                prompts: [{ identifier: 'main', name: 'Main', content: 'main' }],
                prompt_order: [{ character_id: 100000, order: [{ identifier: 'main' }] }],
            },
        })

        expect(preset.settings.version).toBe(1)
        expect(preset.settings.type).toBe('openai')
        expect(preset.prompts.find((prompt) => prompt.identifier === 'main')?.role).toBe('system')
    })

    test('selects the first custom profile before global profile', () => {
        expect(
            selectDefaultOrderProfile([
                { character_id: 100000, order: [] },
                { character_id: 42, order: [] },
            ])
        ).toBe('42')
    })

    test('falls back to global profile when no custom profile exists', () => {
        expect(selectDefaultOrderProfile([{ character_id: 100000, order: [] }])).toBe('100000')
    })

    test('defaults missing depth, order, role, and injection position', () => {
        const preset = normalizeSillyTavernPreset({
            prompts: [{ identifier: 'custom', name: 'Custom', content: 'x' }],
            prompt_order: [{ character_id: 100000, order: [{ identifier: 'custom' }] }],
        })
        const prompt = preset.prompts.find((item) => item.identifier === 'custom')

        expect(prompt).toMatchObject({
            role: 'system',
            injection_position: 0,
            injection_depth: 4,
            injection_order: 100,
        })
    })

    test('maps SillyTavern sampler fields to ChatterUI sampler ids', () => {
        const sampler = mapSillyTavernPresetToSamplerConfig({
            settings: {
                temperature: 0.7,
                top_p: 0.9,
                top_k: 40,
                top_a: 0.2,
                min_p: 0.1,
                openai_max_context: 16000,
                openai_max_tokens: 1024,
                reasoning_effort: 'max',
                unsupported_field: 'stays in settings',
            },
            prompts: [],
            prompt_order: [],
        })

        expect(sampler[SamplerID.TEMPERATURE]).toBe(0.7)
        expect(sampler[SamplerID.TOP_P]).toBe(0.9)
        expect(sampler[SamplerID.TOP_K]).toBe(40)
        expect(sampler[SamplerID.TOP_A]).toBe(0.2)
        expect(sampler[SamplerID.MIN_P]).toBe(0.1)
        expect(sampler[SamplerID.CONTEXT_LENGTH]).toBe(16000)
        expect(sampler[SamplerID.GENERATED_LENGTH]).toBe(1024)
        expect(sampler[SamplerID.REASONING_EFFORT]).toBe('high')
    })

    test('normalizes multiple ChatterUI thinking formats stored in settings', () => {
        const formats = normalizeChatterUIThinkingFormats({
            chatterui_thinking_formats: [
                {
                    id: 'slow-think',
                    name: 'Slow Think',
                    enabled: true,
                    role: 'assistant',
                    content: '<think>slow</think>',
                    injection_position: 0,
                },
                {
                    name: 'Deep Think',
                    content: '<think>deep</think>',
                    injection_position: 1,
                    injection_depth: 2,
                    injection_order: 500,
                },
            ],
        })

        expect(formats).toHaveLength(2)
        expect(formats[0]).toMatchObject({
            id: 'slow-think',
            name: 'Slow Think',
            enabled: true,
            role: 'assistant',
            content: '<think>slow</think>',
            injection_position: 0,
            injection_depth: 4,
            injection_order: 100,
        })
        expect(formats[1]).toMatchObject({
            name: 'Deep Think',
            enabled: true,
            role: 'system',
            content: '<think>deep</think>',
            injection_position: 1,
            injection_depth: 2,
            injection_order: 500,
        })
        expect(formats[1].id).toBeTruthy()
    })
})
