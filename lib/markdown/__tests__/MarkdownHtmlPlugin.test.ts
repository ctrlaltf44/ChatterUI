// @ts-ignore markdown-it ships no types here
import MarkdownIt from 'markdown-it'

import htmlPlugin from '../MarkdownHtmlPlugin'

describe('htmlPlugin', () => {
    test('renders SillyTavern-style image HTML with curly quotes', () => {
        const md = new MarkdownIt().use(htmlPlugin)
        const text =
            'something like that.\n<div style=\u2018text-align:center:\u2019>\n<img src=\u2018https://file.garden/a/Satori%20all%204.png\u2019 alt=satoriall4 style=\u2018max-width:100%; height:auto;\u2019>'
        const tokens = md.parse(text, {}).flatMap((t: any) => t.children ?? [])
        const image = tokens.find((t: any) => t.type === 'image')
        expect(image?.attrGet('src')).toBe('https://file.garden/a/Satori%20all%204.png')
        expect(image?.content).toBe('satoriall4')
        expect(md.render(text)).not.toContain('&lt;div')
    })

    test('keeps HTML inside code spans literal', () => {
        const md = new MarkdownIt().use(htmlPlugin)
        expect(md.render('`<img src="x.png">`')).toContain('&lt;img')
    })
})
