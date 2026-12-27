import { defaultTemplates } from '../DefaultAPI'
import {
    adaptRequestBodyForAPIError,
    applyRequestCompatibilityActions,
    extractAPIErrorMessage,
} from '../RequestCompatibility'

declare const describe: any
declare const expect: any
declare const test: any

describe('RequestCompatibility', () => {
    test('removes a rejected stop parameter from a proxy error', () => {
        const errorText = `ScyllaProxy Error
Status Code: 400

{"error":{"code":"unsupported_parameter","message":"Unsupported parameter: 'stop' is not supported with this model.","param":"stop","type":"invalid_request_error"}}`
        const adjustment = adaptRequestBodyForAPIError(
            JSON.stringify({
                model: 'gpt-5.6-luna',
                messages: [{ role: 'user', content: 'Hello' }],
                stop: ['</s>'],
                temperature: 0.8,
            }),
            errorText
        )

        expect(adjustment?.action).toEqual({ parameter: 'stop', replacement: undefined })
        expect(JSON.parse(adjustment?.body ?? '{}')).toEqual({
            model: 'gpt-5.6-luna',
            messages: [{ role: 'user', content: 'Hello' }],
            temperature: 0.8,
        })
        expect(extractAPIErrorMessage(errorText)).toBe(
            "Unsupported parameter: 'stop' is not supported with this model."
        )
    })

    test('uses max_completion_tokens when the server requests it', () => {
        const adjustment = adaptRequestBodyForAPIError(
            JSON.stringify({
                model: 'gpt-5',
                messages: [],
                max_tokens: 500,
            }),
            JSON.stringify({
                error: {
                    code: 'unsupported_parameter',
                    message:
                        "Unsupported parameter: 'max_tokens'. Use 'max_completion_tokens' instead.",
                    param: 'max_tokens',
                },
            })
        )

        expect(adjustment?.action).toEqual({
            parameter: 'max_tokens',
            replacement: 'max_completion_tokens',
        })
        expect(JSON.parse(adjustment?.body ?? '{}')).toEqual({
            model: 'gpt-5',
            messages: [],
            max_completion_tokens: 500,
        })
    })

    test('reapplies learned compatibility actions to later requests', () => {
        const body = applyRequestCompatibilityActions(
            JSON.stringify({
                model: 'strict-model',
                messages: [],
                stop: ['END'],
                temperature: 0.7,
            }),
            [{ parameter: 'stop' }, { parameter: 'temperature' }]
        )

        expect(JSON.parse(body)).toEqual({
            model: 'strict-model',
            messages: [],
        })
    })

    test('does not remove required request fields', () => {
        const adjustment = adaptRequestBodyForAPIError(
            JSON.stringify({
                model: 'model',
                messages: [],
            }),
            JSON.stringify({
                error: {
                    code: 'unsupported_parameter',
                    message: "Unsupported parameter: 'messages'.",
                    param: 'messages',
                },
            })
        )

        expect(adjustment).toBeUndefined()
    })

    test('caps OpenAI-compatible stop sequences at four', () => {
        for (const name of [
            'OpenAI',
            'Open Router',
            'Chat Completions',
            'Chat Completions (Vision/Audio)',
        ]) {
            const template = defaultTemplates.find((item) => item.name === name)
            expect(template?.request.stopSequenceLimit).toBe(4)
        }
    })
})
