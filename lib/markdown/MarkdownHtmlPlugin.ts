// Renders the common HTML subset found in SillyTavern cards (images, links,
// basic formatting, layout wrappers) by rewriting it to markdown before parsing.
// Unknown tags such as <think> are left untouched for other plugins.

const ATTR =
    /([\w-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|\u2018([^\u2019]*)\u2019|\u201c([^\u201d]*)\u201d|([^\s>]+))/g

const parseAttrs = (raw: string) => {
    const attrs: Record<string, string> = {}
    for (const m of raw.matchAll(ATTR))
        attrs[m[1].toLowerCase()] = m[2] ?? m[3] ?? m[4] ?? m[5] ?? m[6] ?? ''
    return attrs
}

const cleanLabel = (text: string) => text.replace(/[[\]\n]/g, ' ').trim()
const cleanUrl = (url: string) => url.trim().replace(/[<>\s]/g, '')

const INLINE_MARKS: Record<string, string> = {
    b: '**',
    strong: '**',
    i: '*',
    em: '*',
    s: '~~',
    del: '~~',
    strike: '~~',
}

const BLOCK_TAGS = 'div|p|center|section|article|header|footer|blockquote|figure|figcaption'
const STRIP_TAGS = 'span|font|u|small|big|sup|sub|mark|ins|abbr|cite|q|label'

const convertHtml = (text: string) =>
    text
        .replace(/<img\b([^>]*)\/?>/gi, (_, raw) => {
            const attrs = parseAttrs(raw)
            const src = cleanUrl(attrs.src ?? '')
            if (!src) return ''
            return `\n\n![${cleanLabel(attrs.alt ?? '')}](<${src}>)\n\n`
        })
        .replace(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi, (match, raw, label) => {
            const href = cleanUrl(parseAttrs(raw).href ?? '')
            const content = label.trim()
            if (!href) return content
            return `[${cleanLabel(content) || href}](<${href}>)`
        })
        .replace(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1\s*>/gi, (_, level, content) => {
            return `\n\n${'#'.repeat(Number(level))} ${content.replace(/\s+/g, ' ').trim()}\n\n`
        })
        .replace(
            /<(b|strong|i|em|s|del|strike)\b[^>]*>([\s\S]*?)<\/\1\s*>/gi,
            (_, tag, content) => {
                const mark = INLINE_MARKS[tag.toLowerCase()]
                const trimmed = content.trim()
                return trimmed ? `${mark}${trimmed}${mark}` : content
            }
        )
        .replace(/<br\s*\/?>/gi, '  \n')
        .replace(/<hr\b[^>]*\/?>/gi, '\n\n---\n\n')
        .replace(new RegExp(`</?(?:${BLOCK_TAGS})\\b[^>]*>`, 'gi'), '\n\n')
        .replace(new RegExp(`</?(?:${STRIP_TAGS})\\b[^>]*>`, 'gi'), '')
        .replace(/\n{3,}/g, '\n\n')

// Leave fenced and inline code alone so HTML examples still display literally.
const CODE = /(```[\s\S]*?(?:```|$)|~~~[\s\S]*?(?:~~~|$)|`[^`\n]*`)/g

export const convertHtmlToMarkdown = (text: string) => {
    if (!text.includes('<')) return text
    return text
        .split(CODE)
        .map((part, index) => (index % 2 === 1 ? part : convertHtml(part)))
        .join('')
}

export default function htmlPlugin(md: any) {
    md.core.ruler.after('normalize', 'html_subset', (state: any) => {
        state.src = convertHtmlToMarkdown(state.src)
    })
}
