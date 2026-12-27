jest.mock('expo-application', () => ({ nativeApplicationVersion: 'test' }))
jest.mock('expo/fetch', () => ({ fetch: jest.fn() }))
jest.mock('../../SSEFetch', () => ({ SSEFetch: class {} }))
jest.mock('@lib/state/Logger', () => ({ Logger: {} }))
jest.mock('@lib/storage/MMKV', () => ({ mmkv: { getBoolean: () => false } }))
jest.mock('../ContextBuilder', () => ({ buildContext: jest.fn() }))
jest.mock('../RequestBuilder', () => ({ buildRequest: jest.fn() }))

const { createSpaceReplacementDecoder, createStreamStopFilter } =
    require('../APIBuilder') as typeof import('../APIBuilder')

declare const describe: any
declare const expect: any
declare const jest: any
declare const test: any

describe('stream stop filtering', () => {
    test('does not leak a stop sequence split across stream chunks', () => {
        const chunks: string[] = []
        const filter = createStreamStopFilter(['<END>'], (text) => chunks.push(text))

        filter.push('hello<EN')
        filter.push('D>ignored')
        filter.flush()

        expect(chunks.join('')).toBe('hello')
    })

    test('flushes a partial non-stop suffix at normal completion', () => {
        const chunks: string[] = []
        const filter = createStreamStopFilter(['STOP'], (text) => chunks.push(text))

        filter.push('hello STO')
        filter.flush()

        expect(chunks.join('')).toBe('hello STO')
    })
})

describe('space replacement decoding', () => {
    test('restores spaces, including astral characters split across chunks', () => {
        const braille = createSpaceReplacementDecoder('\u2800')
        expect(braille.push('hi\u2800there\u2800') + braille.flush()).toBe('hi there ')

        const astral = '\u{1D7D8}'
        const decoder = createSpaceReplacementDecoder(astral)
        const out = decoder.push('a' + astral[0]) + decoder.push(astral[1] + 'b') + decoder.flush()
        expect(out).toBe('a b')
    })
})

describe('non-stream responses', () => {
    const { splitNonStreamEvent } = require('../APIBuilder') as typeof import('../APIBuilder')

    test('maps an OpenAI-style message onto delta events, reasoning first', () => {
        const events = splitNonStreamEvent(
            JSON.stringify({
                choices: [{ message: { content: 'Hi', reasoning_content: 'think' } }],
            })
        ).map((e) => JSON.parse(e).choices[0].delta)
        expect(events).toEqual([
            { reasoning: 'think', reasoning_content: 'think' },
            { content: 'Hi' },
        ])
    })

    test('leaves streamed delta events untouched', () => {
        const delta = JSON.stringify({ choices: [{ delta: { content: 'x' } }] })
        expect(splitNonStreamEvent(delta)).toEqual([delta])
    })
})
