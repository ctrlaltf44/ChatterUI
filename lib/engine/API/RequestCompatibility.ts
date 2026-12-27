type RequestBody = Record<string, unknown>

export type RequestCompatibilityAction = {
    parameter: string
    replacement?: string
}

export type RequestCompatibilityAdjustment = {
    action: RequestCompatibilityAction
    body: string
    message: string
}

const removableParameters = new Set([
    'frequency_penalty',
    'max_completion_tokens',
    'max_tokens',
    'presence_penalty',
    'reasoning',
    'reasoning_effort',
    'seed',
    'stop',
    'stop_sequences',
    'temperature',
    'top_k',
    'top_p',
])

export const adaptRequestBodyForAPIError = (
    body: string,
    errorText: string
): RequestCompatibilityAdjustment | undefined => {
    const request = parseObject(body)
    const error = parseAPIError(errorText)
    if (!request || !error.parameter || !isUnsupportedParameterError(error)) return

    const parameter = error.parameter
    if (!removableParameters.has(parameter) || !(parameter in request)) return

    const replacement = getReplacementParameter(parameter, error.message)
    if (replacement && !(replacement in request)) {
        request[replacement] = request[parameter]
    }
    delete request[parameter]

    return {
        action: {
            parameter: parameter,
            replacement: replacement,
        },
        body: JSON.stringify(request),
        message: error.message,
    }
}

export const applyRequestCompatibilityActions = (
    body: string,
    actions: RequestCompatibilityAction[]
) => {
    const request = parseObject(body)
    if (!request) return body

    let changed = false
    for (const action of actions) {
        if (!(action.parameter in request)) continue
        if (action.replacement && !(action.replacement in request)) {
            request[action.replacement] = request[action.parameter]
        }
        delete request[action.parameter]
        changed = true
    }

    return changed ? JSON.stringify(request) : body
}

export const extractAPIErrorMessage = (errorText: string) => {
    return parseAPIError(errorText).message || undefined
}

const parseObject = (value: string): RequestBody | undefined => {
    try {
        const parsed = JSON.parse(value)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return parsed as RequestBody
        }
    } catch {}
    return undefined
}

const parseAPIError = (errorText: string) => {
    const parsed = parseErrorPayload(errorText)
    const error =
        parsed?.error && typeof parsed.error === 'object' && !Array.isArray(parsed.error)
            ? (parsed.error as RequestBody)
            : parsed
    const message =
        typeof error?.message === 'string'
            ? error.message
            : (extractJSONString(errorText, 'message') ?? '')
    const parameter =
        typeof error?.param === 'string'
            ? error.param
            : (extractJSONString(errorText, 'param') ?? extractParameterFromMessage(message))
    const code =
        typeof error?.code === 'string' ? error.code : (extractJSONString(errorText, 'code') ?? '')

    return {
        code: code,
        message: message,
        parameter: parameter,
    }
}

const parseErrorPayload = (errorText: string): RequestBody | undefined => {
    const direct = parseObject(errorText.trim())
    if (direct) return direct

    const nestedStart = errorText.lastIndexOf('{"error"')
    if (nestedStart === -1) return undefined
    return parseObject(errorText.slice(nestedStart).trim())
}

const extractJSONString = (text: string, key: string) => {
    const match = text.match(new RegExp(`"${key}"\\s*:\\s*"((?:\\\\.|[^"])*)"`))
    if (!match) return undefined
    try {
        return JSON.parse(`"${match[1]}"`) as string
    } catch {
        return match[1]
    }
}

const extractParameterFromMessage = (message: string) => {
    return message.match(/(?:parameter|param(?:eter)?)\s*:?\s*['"`]([^'"`]+)['"`]/i)?.[1]
}

const isUnsupportedParameterError = ({ code, message }: { code: string; message: string }) => {
    return (
        code === 'unsupported_parameter' ||
        /unsupported parameter|not supported|does not support|only (?:the )?default/i.test(message)
    )
}

const getReplacementParameter = (parameter: string, message: string) => {
    if (parameter === 'max_tokens' && /\bmax_completion_tokens\b/i.test(message)) {
        return 'max_completion_tokens'
    }
    if (parameter === 'max_completion_tokens' && /\bmax_tokens\b/i.test(message)) {
        return 'max_tokens'
    }
    return undefined
}
