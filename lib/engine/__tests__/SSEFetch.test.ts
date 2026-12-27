jest.mock('expo/fetch', () => ({
    fetch: jest.fn(),
}))
jest.mock('@lib/state/Logger', () => ({
    Logger: {
        debug: jest.fn(),
        error: jest.fn(),
        warn: jest.fn(),
    },
}))

declare const describe: any
declare const beforeEach: any
declare const expect: any
declare const jest: any
declare const test: any

const { fetch } = require('expo/fetch')
const { SSEFetch } = require('../SSEFetch') as typeof import('../SSEFetch')

const responseForChunks = (chunks: Uint8Array[]) => {
    const reader = {
        cancel: jest.fn(async () => {}),
        read: jest.fn(),
    }
    for (const chunk of chunks) {
        reader.read.mockResolvedValueOnce({ done: false, value: chunk })
    }
    reader.read.mockResolvedValue({ done: true, value: undefined })
    return {
        reader: reader,
        response: {
            status: 200,
            body: { getReader: () => reader },
            text: async () => '',
        },
    }
}

const runStream = async (chunks: Uint8Array[], endpoint = 'https://parse.example.test/v1') => {
    const { response, reader } = responseForChunks(chunks)
    fetch.mockResolvedValueOnce(response)
    const events: string[] = []
    const errors: (string | undefined)[] = []
    const sse = new SSEFetch()
    sse.setOnEvent((event) => events.push(event))
    sse.setOnError((error) => errors.push(error))
    await sse.start({ endpoint: endpoint, method: 'GET', headers: {}, body: '' })
    return { events: events, errors: errors, reader: reader }
}

describe('SSEFetch request compatibility', () => {
    beforeEach(() => {
        fetch.mockReset()
    })

    test('retries after removing an unsupported stop parameter', async () => {
        const fetchMock = fetch as any
        const reader = {
            cancel: jest.fn(async () => {}),
            read: jest.fn(async () => ({ done: true, value: undefined })),
        }
        fetchMock
            .mockResolvedValueOnce({
                status: 400,
                body: null,
                text: async () =>
                    JSON.stringify({
                        error: {
                            code: 'unsupported_parameter',
                            message:
                                "Unsupported parameter: 'stop' is not supported with this model.",
                            param: 'stop',
                        },
                    }),
            })
            .mockResolvedValueOnce({
                status: 200,
                body: {
                    getReader: () => reader,
                },
                text: async () => '',
            })

        const onError = jest.fn()
        const onClose = jest.fn()
        const sse = new SSEFetch()
        sse.setOnError(onError)
        sse.setOnClose(onClose)

        await sse.start({
            endpoint: 'https://example.test/v1',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                model: 'gpt-5.6-test',
                messages: [{ role: 'user', content: 'Hello' }],
                stop: ['</s>'],
            }),
        })

        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
            model: 'gpt-5.6-test',
            messages: [{ role: 'user', content: 'Hello' }],
        })
        expect(onError).not.toHaveBeenCalled()
        expect(onClose).toHaveBeenCalledTimes(1)
    })

    test('retries when a proxy streams an unsupported-parameter error as model text', async () => {
        const fetchMock = fetch as any
        const proxyError = `ScyllaProxy Error
Status Code: 400
Model: gpt-5.6-test

{"error":{"code":"unsupported_parameter","message":"Unsupported parameter: 'stop' is not supported with this model.","param":"stop","type":"invalid_request_error"}}`
        const errorEvent = new TextEncoder().encode(
            `data: ${JSON.stringify({
                choices: [{ delta: { content: proxyError } }],
            })}\n\n`
        )
        const errorReader = {
            cancel: jest.fn(async () => {}),
            read: jest
                .fn()
                .mockResolvedValueOnce({ done: false, value: errorEvent })
                .mockResolvedValue({ done: true, value: undefined }),
        }
        const successReader = {
            cancel: jest.fn(async () => {}),
            read: jest.fn(async () => ({ done: true, value: undefined })),
        }
        fetchMock
            .mockResolvedValueOnce({
                status: 200,
                body: {
                    getReader: () => errorReader,
                },
                text: async () => '',
            })
            .mockResolvedValueOnce({
                status: 200,
                body: {
                    getReader: () => successReader,
                },
                text: async () => '',
            })

        const onEvent = jest.fn()
        const onError = jest.fn()
        const onClose = jest.fn()
        const sse = new SSEFetch()
        sse.setOnEvent(onEvent)
        sse.setOnError(onError)
        sse.setOnClose(onClose)

        await sse.start({
            endpoint: 'https://stream-error.example.test/v1',
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
            },
            body: JSON.stringify({
                model: 'gpt-5.6-stream-test',
                messages: [{ role: 'user', content: 'Hello' }],
                stop: ['</s>'],
            }),
        })

        expect(fetchMock).toHaveBeenCalledTimes(2)
        expect(JSON.parse(fetchMock.mock.calls[1][1].body)).toEqual({
            model: 'gpt-5.6-stream-test',
            messages: [{ role: 'user', content: 'Hello' }],
        })
        expect(errorReader.cancel).toHaveBeenCalledTimes(1)
        expect(onEvent).not.toHaveBeenCalled()
        expect(onError).not.toHaveBeenCalled()
        expect(onClose).toHaveBeenCalledTimes(1)
    })
    test('expires compatibility entries after their TTL', async () => {
        const realNow = Date.now()
        let now = realNow + 24 * 60 * 60 * 1000
        const nowSpy = jest.spyOn(Date, 'now').mockImplementation(() => now)
        const endpoint = 'https://ttl-cache.example.test/v1'
        const request = {
            model: 'ttl-model',
            messages: [],
            stop: ['END'],
        }
        const fetchedBodies: any[] = []
        fetch.mockImplementation(async (_endpoint: string, options: any) => {
            const body = JSON.parse(options.body)
            fetchedBodies.push(body)
            if (body.stop) {
                return {
                    status: 400,
                    body: null,
                    text: async () =>
                        '{"error":{"code":"unsupported_parameter","message":"Unsupported parameter: \'stop\'","param":"stop"}}',
                }
            }
            return responseForChunks([]).response
        })

        const start = () =>
            new SSEFetch().start({
                endpoint: endpoint,
                method: 'POST',
                headers: {},
                body: JSON.stringify(request),
            })

        try {
            await start()
            const freshCall = fetchedBodies.length
            await start()
            expect(fetchedBodies[freshCall].stop).toBeUndefined()

            now += 31 * 60 * 1000
            const expiredCall = fetchedBodies.length
            await start()
            expect(fetchedBodies[expiredCall].stop).toEqual(['END'])
        } finally {
            nowSpy.mockRestore()
        }
    })

    test('bounds compatibility entries and refreshes recently used entries by LRU', async () => {
        const realNow = Date.now()
        const nowSpy = jest
            .spyOn(Date, 'now')
            .mockImplementation(() => realNow + 48 * 60 * 60 * 1000)
        const firstBodies = new Map<string, any>()
        fetch.mockImplementation(async (endpoint: string, options: any) => {
            const body = JSON.parse(options.body)
            if (!firstBodies.has(endpoint)) firstBodies.set(endpoint, body)
            if (body.stop) {
                return {
                    status: 400,
                    body: null,
                    text: async () =>
                        '{"error":{"code":"unsupported_parameter","message":"Unsupported parameter: \'stop\'","param":"stop"}}',
                }
            }
            return responseForChunks([]).response
        })

        const start = (index: number) =>
            new SSEFetch().start({
                endpoint: `https://lru-cache-${index}.example.test/v1`,
                method: 'POST',
                headers: {},
                body: JSON.stringify({ model: 'lru-model', stop: ['END'] }),
            })

        try {
            for (let index = 0; index < 64; index++) await start(index)

            // Touch entry zero before inserting one more, making entry one the LRU victim.
            firstBodies.clear()
            await start(0)
            expect(firstBodies.get('https://lru-cache-0.example.test/v1').stop).toBeUndefined()
            await start(64)

            firstBodies.clear()
            await start(0)
            await start(1)
            expect(firstBodies.get('https://lru-cache-0.example.test/v1').stop).toBeUndefined()
            expect(firstBodies.get('https://lru-cache-1.example.test/v1').stop).toEqual(['END'])
        } finally {
            nowSpy.mockRestore()
        }
    })
})

describe('SSEFetch stream parsing', () => {
    const encoder = new TextEncoder()

    beforeEach(() => {
        fetch.mockReset()
    })

    test('preserves SSE records across every possible two-chunk byte boundary', async () => {
        const bytes = encoder.encode('data: {"text":"hé🙂"}\n\ndata: {"n":2}\n\n')
        for (let boundary = 0; boundary <= bytes.length; boundary++) {
            fetch.mockReset()
            const { events, errors } = await runStream([
                bytes.slice(0, boundary),
                bytes.slice(boundary),
            ])
            expect(events).toEqual(['{"text":"hé🙂"}', '{"n":2}'])
            expect(errors).toEqual([])
        }
    })

    test('uses streaming UTF-8 decoding when every byte is a separate chunk', async () => {
        const bytes = encoder.encode('data: {"text":"Zażółć 🌍"}\n\n')
        const chunks = Array.from(bytes, (_value, index) => bytes.slice(index, index + 1))
        const { events } = await runStream(chunks)
        expect(events).toEqual(['{"text":"Zażółć 🌍"}'])
    })

    test('joins multiline SSE data and handles comments and split CRLF delimiters', async () => {
        const chunks = [
            encoder.encode(': keepalive\r\ndata: first\r'),
            encoder.encode('\ndata: second\r'),
            encoder.encode('\n\r'),
            encoder.encode('\n'),
        ]
        const { events } = await runStream(chunks)
        expect(events).toEqual(['first\nsecond'])
    })

    test('flushes unterminated SSE and NDJSON records at EOF', async () => {
        const sse = await runStream([encoder.encode('data: final')])
        expect(sse.events).toEqual(['final'])

        fetch.mockReset()
        const ndjson = await runStream([encoder.encode('  {"response":"done"}')])
        expect(ndjson.events).toEqual(['{"response":"done"}'])
    })

    test('buffers arbitrary NDJSON boundaries without dropping or duplicating records', async () => {
        const bytes = encoder.encode('{"response":"hé"}\n{"response":"llo"}\n{"done":true}')
        const chunks = Array.from(bytes, (_value, index) => bytes.slice(index, index + 1))
        const { events } = await runStream(chunks)
        expect(events).toEqual(['{"response":"hé"}', '{"response":"llo"}', '{"done":true}'])
    })

    test('ignores only the exact SSE DONE sentinel', async () => {
        const { events } = await runStream([
            encoder.encode('data: [DONE]\n\ndata: [DONE] trailing\n\ndata:  [DONE]\n\n'),
        ])
        expect(events).toEqual(['[DONE] trailing', ' [DONE]'])
    })

    test('propagates JSON provider errors delivered in an HTTP-200 stream', async () => {
        const payload = 'data: {"error":{"message":"provider exploded"}}\n\n'
        const { events, errors, reader } = await runStream([encoder.encode(payload)])
        expect(events).toEqual([])
        expect(errors).toEqual(['provider exploded'])
        expect(reader.cancel).toHaveBeenCalledTimes(1)
    })

    test('propagates a streamed proxy error when it cannot be compatibility-retried', async () => {
        const proxyError = 'ScyllaProxy Error\\nStatus Code: 500\\nupstream unavailable'
        const payload = `data: ${JSON.stringify({
            choices: [{ delta: { content: proxyError } }],
        })}\n\n`
        const { events, errors } = await runStream([encoder.encode(payload)])
        expect(events).toEqual([])
        expect(errors).toEqual([proxyError])
    })
})

describe('SSEFetch buffered (non-stream) mode', () => {
    beforeEach(() => {
        fetch.mockReset()
    })

    const runBuffered = async (chunks: string[]) => {
        const { response } = responseForChunks(chunks.map((c) => new TextEncoder().encode(c)))
        fetch.mockResolvedValueOnce(response)
        const events: string[] = []
        const sse = new SSEFetch()
        sse.setOnEvent((event) => events.push(event))
        await sse.start({
            endpoint: 'https://b.example.test/v1',
            method: 'GET',
            headers: {},
            body: '',
            buffered: true,
        })
        return events
    }

    test('emits a JSON body split across chunks once, after it completes', async () => {
        const body = JSON.stringify({ choices: [{ message: { content: 'line1\nline2' } }] })
        expect(await runBuffered([body.slice(0, 20), body.slice(20)])).toEqual([body])
    })

    test('still parses SSE when the server streams despite stream:false', async () => {
        const events = await runBuffered(['data: {"a":1}\n\n', 'data: {"a":2}\n\ndata: [DONE]\n\n'])
        expect(events).toEqual(['{"a":1}', '{"a":2}'])
    })
})
