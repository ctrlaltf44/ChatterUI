import { defaultSamplerConfig, SamplerID } from '@lib/constants/SamplerData'

import type { APIConfiguration } from '../APIBuilder.types'
import { buildRequest } from '../RequestBuilder'

declare const describe: any
declare const expect: any
declare const test: any

const customConfig: APIConfiguration = {
    version: 1,
    name: 'Custom',
    defaultValues: {
        endpoint: '',
        modelEndpoint: '',
        prefill: '',
        firstMessage: '',
        key: '',
        model: { id: 'model "quoted"' },
    },
    features: {
        usePrefill: false,
        useFirstMessage: false,
        useKey: false,
        useModel: true,
        multipleModels: false,
    },
    request: {
        requestType: 'stream',
        samplerFields: [
            { samplerID: SamplerID.GENERATED_LENGTH, externalName: 'max_tokens' },
            { samplerID: SamplerID.TEMPERATURE, externalName: 'temperature' },
        ],
        useStop: true,
        stopKey: 'stop',
        promptKey: 'messages',
        completionType: {
            type: 'chatCompletions',
            userRole: 'user',
            systemRole: 'system',
            assistantRole: 'assistant',
            contentName: 'content',
        },
        authHeader: 'Authorization',
        authPrefix: 'Bearer ',
        responseParsePattern: 'choices.0.delta.content',
        removeLength: false,
    },
    payload: {
        type: 'custom',
        customPayload:
            '{"model":"{{model}}","messages":"{{prompt}}","stop":"{{stop}}","max_tokens":"{{generated_length}}","temperature":"{{temp}}"}',
    },
    model: {
        useModelContextLength: false,
        nameParser: 'id',
        contextSizeParser: '',
        modelListParser: '',
    },
    ui: {
        editableCompletionPath: true,
        editableModelPath: true,
        selectableModel: true,
    },
}

describe('custom request payload compatibility', () => {
    test('expands macros immutably with JSON-safe native values', async () => {
        const original =
            customConfig.payload.type === 'custom' ? customConfig.payload.customPayload : ''
        const request = await buildRequest({
            apiConfig: customConfig,
            apiValues: {
                ...customConfig.defaultValues,
                configName: 'Custom',
            },
            samplers: {
                ...defaultSamplerConfig,
                [SamplerID.GENERATED_LENGTH]: 321,
                [SamplerID.TEMPERATURE]: 0.75,
            },
            instruct: { format_mode: 'legacy' } as never,
            stopSequence: ['END"HERE'],
            prompt: [{ role: 'user', content: 'Hello "JSON"' }],
        })

        expect(JSON.parse(request as string)).toEqual({
            model: 'model "quoted"',
            messages: [{ role: 'user', content: 'Hello "JSON"' }],
            stop: ['END"HERE'],
            max_tokens: 321,
            temperature: 0.75,
        })
        expect(customConfig.payload.type === 'custom' && customConfig.payload.customPayload).toBe(
            original
        )
    })
})
