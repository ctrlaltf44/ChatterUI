import type { Message } from './ContextBuilder'

type PromptPostProcessingOptions = {
    assistantRole: string
    charName: string
    contentName: string
    systemRole: string
    userName: string
    userRole: string
}

type MergeOptions = PromptPostProcessingOptions & {
    placeholders: boolean
    single: boolean
    strict: boolean
    tools: boolean
}

const PROMPT_PLACEHOLDER = "Let's get started."

export const postProcessSillyTavernMessages = (
    messages: Message[],
    type: unknown,
    options: PromptPostProcessingOptions
) => {
    switch (type) {
        case 'merge':
        case 'claude':
            return mergeMessages(messages, {
                ...options,
                placeholders: false,
                single: false,
                strict: false,
                tools: false,
            })
        case 'merge_tools':
            return mergeMessages(messages, {
                ...options,
                placeholders: false,
                single: false,
                strict: false,
                tools: true,
            })
        case 'semi':
            return mergeMessages(messages, {
                ...options,
                placeholders: false,
                single: false,
                strict: true,
                tools: false,
            })
        case 'semi_tools':
            return mergeMessages(messages, {
                ...options,
                placeholders: false,
                single: false,
                strict: true,
                tools: true,
            })
        case 'strict':
            return mergeMessages(messages, {
                ...options,
                placeholders: true,
                single: false,
                strict: true,
                tools: false,
            })
        case 'strict_tools':
            return mergeMessages(messages, {
                ...options,
                placeholders: true,
                single: false,
                strict: true,
                tools: true,
            })
        case 'single':
            return mergeMessages(messages, {
                ...options,
                placeholders: false,
                single: true,
                strict: true,
                tools: false,
            })
        default:
            return messages
    }
}

const mergeMessages = (messages: Message[], options: MergeOptions): Message[] => {
    const normalized = messages.map((message) => normalizeMessage(message, options))
    const merged: Message[] = []

    for (const message of normalized) {
        const previous = merged[merged.length - 1]
        const content = message[options.contentName]
        if (previous?.role === message.role && hasContent(content) && message.role !== 'tool') {
            previous[options.contentName] = mergeContent(previous[options.contentName], content)
            continue
        }
        merged.push(message)
    }

    if (merged.length === 0) {
        merged.push(createTextMessage(options.userRole, PROMPT_PLACEHOLDER, options.contentName))
    }

    if (!options.strict) return merged

    for (let index = 1; index < merged.length; index++) {
        if (merged[index].role === options.systemRole) merged[index].role = options.userRole
    }

    if (options.placeholders) {
        if (
            merged[0].role === options.systemRole &&
            (merged.length === 1 || merged[1].role !== options.userRole)
        ) {
            merged.splice(
                1,
                0,
                createTextMessage(options.userRole, PROMPT_PLACEHOLDER, options.contentName)
            )
        } else if (merged[0].role !== options.systemRole && merged[0].role !== options.userRole) {
            merged.unshift(
                createTextMessage(options.userRole, PROMPT_PLACEHOLDER, options.contentName)
            )
        }
    }

    return mergeMessages(merged, {
        ...options,
        single: false,
        strict: false,
    })
}

const normalizeMessage = (message: Message, options: MergeOptions): Message => {
    const normalized = { ...message } as Message & Record<string, unknown>
    let content = normalized[options.contentName]
    if (!content) content = ''

    const name = typeof normalized.name === 'string' ? normalized.name : ''
    if (
        normalized.role === options.systemRole &&
        name === 'example_assistant' &&
        options.charName
    ) {
        content = prefixContent(content, `${options.charName}: `)
    }
    if (normalized.role === options.systemRole && name === 'example_user' && options.userName) {
        content = prefixContent(content, `${options.userName}: `)
    }
    if (name && normalized.role !== options.systemRole) {
        content = prefixContent(content, `${name}: `)
    }

    if (normalized.role === 'tool' && !options.tools) normalized.role = options.userRole

    if (options.single) {
        if (normalized.role === options.assistantRole && options.charName) {
            content = prefixContent(content, `${options.charName}: `)
        }
        if (normalized.role === options.userRole && options.userName) {
            content = prefixContent(content, `${options.userName}: `)
        }
        normalized.role = options.userRole
    }

    normalized[options.contentName] = content
    delete normalized.name
    if (!options.tools) {
        delete normalized.tool_calls
        delete normalized.tool_call_id
    }
    return normalized
}

const prefixContent = (content: Message[string], prefix: string): Message[string] => {
    if (typeof content === 'string') {
        return content.startsWith(prefix) ? content : `${prefix}${content}`
    }
    if (!Array.isArray(content)) return content

    const output = content.map((item) => ({ ...item }))
    const firstText = output.find((item) => 'text' in item)
    if (firstText && 'text' in firstText) {
        if (!firstText.text.startsWith(prefix)) firstText.text = `${prefix}${firstText.text}`
        return output
    }
    return [{ type: 'text', text: prefix }, ...output]
}

const mergeContent = (previous: Message[string], next: Message[string]): Message[string] => {
    if (typeof previous === 'string' && typeof next === 'string') {
        return `${previous}\n\n${next}`
    }

    const output = [...toContentParts(previous)]
    appendText(output, '\n\n')
    for (const item of toContentParts(next)) {
        if ('text' in item) appendText(output, item.text, item.type)
        else output.push(item)
    }
    return output
}

const toContentParts = (content: Message[string]) => {
    if (typeof content === 'string') return [{ type: 'text' as const, text: content }]
    return Array.isArray(content) ? content.map((item) => ({ ...item })) : []
}

const appendText = (
    content: ReturnType<typeof toContentParts>,
    text: string,
    type: 'input_text' | 'text' = 'text'
) => {
    const previous = content[content.length - 1]
    if (previous && 'text' in previous) {
        previous.text += text
        return
    }
    content.push({ type, text })
}

const hasContent = (content: Message[string]) => {
    if (typeof content === 'string') return !!content
    return Array.isArray(content) && content.length > 0
}

const createTextMessage = (role: string, content: string, contentName: string): Message => ({
    role: role,
    [contentName]: content,
})
