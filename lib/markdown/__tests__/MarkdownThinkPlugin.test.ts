import { MarkdownIt } from 'react-native-markdown-display'

import thinkPlugin from '../MarkdownThinkPlugin'

const customTags = [{ open: 'BB CHANNEL START', close: 'BB CHANNEL END' }]

const parse = (source: string, tags = customTags) =>
    MarkdownIt().use(thinkPlugin, { tags }).parse(source, {})

describe('MarkdownThinkPlugin fenced thinking', () => {
    test('recognizes custom thinking markers inside a code fence', () => {
        const tokens = parse(
            '```\nBB CHANNEL START\nPrivate channel content.\nBB CHANNEL END\n```\nVisible reply.'
        )

        expect(tokens[0].type).toBe('think')
        expect(tokens[0].info).toBe(true)
        expect(
            tokens[0].children?.some(
                (token: { content: string }) => token.content === 'Private channel content.'
            )
        ).toBe(true)
        expect(
            tokens.some((token: { content: string }) => token.content === 'Visible reply.')
        ).toBe(true)
    })

    test('recognizes multiline tags that include the code fence', () => {
        const tokens = parse(
            '```\nBB CHANNEL START\nPrivate channel content.\nBB CHANNEL END\n```\nVisible reply.',
            [
                {
                    open: '```\nBB CHANNEL START',
                    close: 'BB CHANNEL END\n```',
                },
            ]
        )

        expect(tokens[0].type).toBe('think')
        expect(tokens[0].info).toBe(true)
        expect(
            tokens.some((token: { content: string }) => token.content === 'Visible reply.')
        ).toBe(true)
    })

    test('recognizes an unfinished fenced thinking block while streaming', () => {
        const tokens = parse('```\nBB CHANNEL START\nStill writing the channel')

        expect(tokens).toHaveLength(1)
        expect(tokens[0].type).toBe('think')
        expect(tokens[0].info).toBe(false)
    })

    test('leaves ordinary code fences unchanged', () => {
        const tokens = parse('```\nordinary code\n```')

        expect(tokens[0].type).toBe('fence')
    })
})
