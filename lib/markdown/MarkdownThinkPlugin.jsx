import { thinkTags } from './ThinkTags'

export default thinkPlugin

function thinkPlugin(md, options = {}) {
    const getTags = () => options.tags ?? thinkTags

    md.block.ruler.before('fence', 'fenced_think', function (state, startLine, endLine, silent) {
        const openingFence = getLine(state, startLine).trim()
        const fenceMatch = openingFence.match(/^(`{3,}|~{3,})/)
        if (!fenceMatch) return false

        const fenceMarker = fenceMatch[1][0]
        const minimumFenceLength = fenceMatch[1].length
        let fenceEndLine = endLine

        for (let i = startLine + 1; i < endLine; i++) {
            const candidate = getLine(state, i).trim()
            if (
                candidate.length >= minimumFenceLength &&
                [...candidate].every((character) => character === fenceMarker)
            ) {
                fenceEndLine = i
                break
            }
        }

        const blockEndLine = fenceEndLine < endLine ? fenceEndLine + 1 : endLine
        const blockText = Array.from({ length: blockEndLine - startLine }, (_, index) =>
            getLine(state, startLine + index)
        ).join('\n')
        const tags = getTags()
        let activeTag = null
        let openingMatch = null

        for (const tag of tags) {
            const match = findOpenTag(blockText, tag.open)
            if (match) {
                activeTag = tag
                openingMatch = match
                break
            }
        }

        if (!activeTag || !openingMatch) return false
        if (silent) return true

        const contentStart = openingMatch.index + openingMatch[0].length
        const closeIndex = blockText.indexOf(activeTag.close, contentStart)
        const hasCloseTag = closeIndex !== -1
        const content = blockText.slice(contentStart, hasCloseTag ? closeIndex : undefined)

        state.line = blockEndLine

        const token = state.push('think', '', 0)
        token.hidden = true
        token.map = [startLine, state.line]
        token.info = hasCloseTag
        token.children = md.parse(content.trim(), state.env)

        return true
    })

    md.block.ruler.before('paragraph', 'think', function (state, startLine, endLine, silent) {
        let tagLine = -1
        let activeTag = null
        const tags = getTags()

        for (let i = startLine; i < endLine; i++) {
            const pos = state.bMarks[i] + state.tShift[i]
            const max = state.eMarks[i]
            const line = state.src.slice(pos, max)

            for (const tag of tags) {
                const match = matchOpenTag(line.slice(line.search(/\S|$/)), tag.open)
                if (match) {
                    tagLine = i
                    activeTag = tag
                    break
                }
            }

            if (tagLine !== -1) break
        }

        if (tagLine === -1 || !activeTag) return false

        if (tagLine > startLine) {
            state.lineMax = startLine
            return false
        }

        let pos = state.bMarks[tagLine] + state.tShift[tagLine]
        let max = state.eMarks[tagLine]
        let line = state.src.slice(pos, max)

        // Trim left only for matching, preserve original for slicing
        const trimmed = line.trimStart()
        const openIndex = line.indexOf(trimmed)

        const match = matchOpenTag(trimmed, activeTag.open)
        if (!match) return false

        const matchIndex = openIndex + match.index
        const openLength = match[0].length

        if (silent) return true

        if (matchIndex > 0) {
            const textToken = state.push('paragraph', '', 0)
            textToken.children = md.parse(line.slice(0, matchIndex), state.env)
        }

        let trailing
        let hasCloseTag = false
        let nextLine = tagLine + 1
        const contentLines = []

        let inlineContent = line.slice(matchIndex + openLength)

        if (inlineContent.trim().length) {
            const closeIndex = inlineContent.indexOf(activeTag.close)

            if (closeIndex !== -1) {
                contentLines.push(inlineContent.slice(0, closeIndex))

                if (closeIndex + activeTag.close.length < inlineContent.length) {
                    trailing = inlineContent.slice(closeIndex + activeTag.close.length)
                }

                hasCloseTag = true
                nextLine--
            } else {
                contentLines.push(inlineContent)
            }
        }

        while (!hasCloseTag && nextLine < endLine) {
            pos = state.bMarks[nextLine] + state.tShift[nextLine]
            max = state.eMarks[nextLine]
            line = state.src.slice(pos, max)

            const closeIndex = line.indexOf(activeTag.close)

            if (closeIndex !== -1) {
                if (closeIndex > 0) {
                    contentLines.push(line.slice(0, closeIndex))
                }

                if (closeIndex + activeTag.close.length < line.length) {
                    trailing = line.slice(closeIndex + activeTag.close.length)
                }

                hasCloseTag = true
                break
            }

            contentLines.push(line.trim())
            nextLine++
        }

        state.line = hasCloseTag ? nextLine + 1 : endLine

        const token = state.push('think', '', 0)
        token.hidden = true
        token.map = [tagLine, state.line]
        token.info = hasCloseTag

        token.children = md.parse(contentLines.join('\n').trim(), state.env)

        if (trailing) {
            const textToken = state.push('paragraph', '', 0)
            textToken.children = md.parse(trailing, state.env)
        }

        return true
    })
}

function getLine(state, lineNumber) {
    const start = state.bMarks[lineNumber] + state.tShift[lineNumber]
    return state.src.slice(start, state.eMarks[lineNumber])
}

function findOpenTag(text, open) {
    if (!(open instanceof RegExp)) {
        const index = text.indexOf(open)
        return index === -1 ? null : { 0: open, index: index }
    }

    let offset = 0
    for (const line of text.split('\n')) {
        const trimmed = line.trimStart()
        const match = trimmed.match(open)
        if (match) {
            return {
                0: match[0],
                index: offset + line.indexOf(trimmed) + match.index,
            }
        }
        offset += line.length + 1
    }
    return null
}

function matchOpenTag(line, open) {
    if (open instanceof RegExp) return line.match(open)
    if (!line.startsWith(open)) return null
    return {
        0: open,
        index: 0,
    }
}
