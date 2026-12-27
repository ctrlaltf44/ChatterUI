module.exports = function doubleQuotePlugin(md) {
    const getQuoteType = (ch) => {
        if (ch === '“') return 'open'
        if (ch === '”') return 'close'
        if (ch === '"') return 'ascii'
        return null
    }

    md.core.ruler.after('inline', 'double_quote', function (state) {
        for (const blockToken of state.tokens) {
            if (blockToken.type !== 'inline' || !blockToken.children) continue

            const children = blockToken.children
            const newChildren = []

            let quoteOpen = false
            let lastOpenIdx = -1
            let lastOpenChar = '"'

            for (let i = 0; i < children.length; i++) {
                const token = children[i]

                if (token.type !== 'text') {
                    newChildren.push(token)
                    continue
                }

                const content = token.content
                let lastPos = 0

                for (let j = 0; j < content.length; j++) {
                    const type = getQuoteType(content[j])
                    if (!type) continue

                    // flush text
                    if (j > lastPos) {
                        const t = new state.Token('text', '', 0)
                        t.content = content.slice(lastPos, j)
                        newChildren.push(t)
                    }

                    const pushText = (text) => {
                        const t = new state.Token('text', '', 0)
                        t.content = text
                        newChildren.push(t)
                    }

                    // Open only when there is not already an active quote span.
                    if ((type === 'open' || type === 'ascii') && !quoteOpen) {
                        const open = new state.Token('double_quote_open', 'span', 1)
                        newChildren.push(open)
                        lastOpenIdx = newChildren.length - 1
                        lastOpenChar = content[j]
                        quoteOpen = true
                    }

                    // Close only when an open quote span exists.
                    else if ((type === 'close' || type === 'ascii') && quoteOpen) {
                        const close = new state.Token('double_quote_close', 'span', -1)
                        newChildren.push(close)
                        lastOpenIdx = -1
                        quoteOpen = false
                    } else {
                        pushText(content[j])
                    }

                    lastPos = j + 1
                }

                if (lastPos < content.length) {
                    const t = new state.Token('text', '', 0)
                    t.content = content.slice(lastPos)
                    newChildren.push(t)
                }
            }

            // safety: revert if last quote never closed
            if (lastOpenIdx !== -1) {
                newChildren[lastOpenIdx] = Object.assign(new state.Token('text', '', 0), {
                    content: lastOpenChar,
                })
            }

            blockToken.children = newChildren
        }
    })
}
