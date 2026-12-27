import { defaultSamplerConfig, SamplerID } from '@lib/constants/SamplerData'

import { defaultTemplates } from '../DefaultAPI'
import { buildRequest } from '../RequestBuilder'

describe('SillyTavern Claude custom Chat Completions request parity', () => {
    const buildClaudeRequest = async (templateName: string) => {
        const apiConfig = defaultTemplates.find((item) => item.name === templateName)
        if (!apiConfig) throw new Error(`Missing API template: ${templateName}`)
        const request = await buildRequest({
            apiConfig: apiConfig,
            apiValues: {
                endpoint: 'https://example.invalid/v1/chat/completions',
                modelEndpoint: 'https://example.invalid/v1/models',
                prefill: '',
                firstMessage: '',
                key: '',
                model: { id: 'claude-opus-4-7' },
                configName: templateName,
            },
            samplers: {
                ...defaultSamplerConfig,
                [SamplerID.CONTEXT_LENGTH]: 60000,
                [SamplerID.GENERATED_LENGTH]: 12000,
                [SamplerID.TEMPERATURE]: 1,
                [SamplerID.TOP_P]: 0.26,
                [SamplerID.PRESENCE_PENALTY]: 0,
                [SamplerID.FREQUENCY_PENALTY]: 0,
                [SamplerID.SEED]: -1,
                [SamplerID.STREAMING]: true,
            },
            instruct: {
                format_mode: 'sillytavern_openai',
            } as never,
            stopSequence: [],
            prompt: [{ role: 'user', content: 'Hello' }],
        })

        return request
    }

    test.each(['Chat Completions', 'OpenAI'])(
        'uses SillyTavern custom Claude fields with the %s template',
        async (templateName) => {
            const request = await buildClaudeRequest(templateName)

            expect(request).toEqual({
                max_tokens: 12000,
                stream: true,
                temperature: 1,
                top_p: 0.26,
                presence_penalty: 0,
                frequency_penalty: 0,
                model: 'claude-opus-4-7',
                messages: [{ role: 'user', content: 'Hello' }],
            })
            expect(request).not.toHaveProperty('max_completion_tokens')
            expect(request).not.toHaveProperty('reasoning')
            expect(request).not.toHaveProperty('reasoning_effort')
            expect(request).not.toHaveProperty('verbosity')
            expect(request).not.toHaveProperty('seed')
            expect(request).not.toHaveProperty('stop')
        }
    )

    test('uses Anthropic-native image blocks and does not advertise unsupported audio', async () => {
        const apiConfig = defaultTemplates.find((item) => item.name === 'Claude')
        if (!apiConfig) throw new Error('Missing Claude API template')
        expect(
            apiConfig.request.completionType.type === 'chatCompletions' &&
                apiConfig.request.completionType.supportsAudio
        ).toBe(false)

        const image = {
            type: 'image' as const,
            source: {
                type: 'base64' as const,
                media_type: 'image/png',
                data: 'aGVsbG8=',
            },
        }
        const request = await buildRequest({
            apiConfig: apiConfig,
            apiValues: {
                endpoint: '',
                modelEndpoint: '',
                prefill: '',
                firstMessage: '',
                key: '',
                model: { id: 'claude-3-5-sonnet' },
                configName: 'Claude',
            },
            samplers: { ...defaultSamplerConfig, [SamplerID.STREAMING]: false },
            instruct: { format_mode: 'legacy', system_prompt: '' } as never,
            stopSequence: [],
            prompt: [{ role: 'user', content: [{ type: 'text', text: 'Look' }, image] }],
        })

        expect(request).toHaveProperty('messages.0.content.1', image)
        expect(request).toHaveProperty('stream', true)
    })

    test('does not rewrite non-SillyTavern requests', async () => {
        const apiConfig = defaultTemplates.find((item) => item.name === 'OpenAI')
        if (!apiConfig) throw new Error('Missing OpenAI API template')
        const request = await buildRequest({
            apiConfig: apiConfig,
            apiValues: {
                endpoint: 'https://example.invalid/v1/chat/completions',
                modelEndpoint: 'https://example.invalid/v1/models',
                prefill: '',
                firstMessage: '',
                key: '',
                model: { id: 'claude-opus-4-7' },
                configName: 'OpenAI',
            },
            samplers: {
                ...defaultSamplerConfig,
                [SamplerID.CONTEXT_LENGTH]: 60000,
                [SamplerID.GENERATED_LENGTH]: 12000,
                [SamplerID.SEED]: -1,
            },
            instruct: {
                format_mode: 'legacy',
            } as never,
            stopSequence: [],
            prompt: [{ role: 'user', content: 'Hello' }],
        })

        expect(request).toHaveProperty('max_completion_tokens', 12000)
        expect(request).toHaveProperty('seed', -1)
    })
})
