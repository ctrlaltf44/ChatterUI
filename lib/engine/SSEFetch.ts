import { fetch } from 'expo/fetch'

import {
    adaptRequestBodyForAPIError,
    applyRequestCompatibilityActions,
    extractAPIErrorMessage,
    type RequestCompatibilityAction,
} from '@lib/engine/API/RequestCompatibility'
import { Logger } from '@lib/state/Logger'

type SSEValues = {
    endpoint: string
    method: 'POST' | 'GET'
    body: string
    headers: any
    // Non-streaming request: read the whole body, then parse it once.
    buffered?: boolean
}

type CompatibilityCacheEntry = {
    actions: RequestCompatibilityAction[]
    expiresAt: number
}

const maxCompatibilityRetries = 8
const maxCompatibilityCacheEntries = 64
const compatibilityCacheTTL = 30 * 60 * 1000
const compatibilityCache = new Map<string, CompatibilityCacheEntry>()
const providerErrorPrefix = 'ScyllaProxy Error'

export class SSEFetch {
    private abortController: AbortController = new AbortController()
    private onEvent = (_data: string) => {}
    private onError = (_message?: string) => {}
    private onClose = () => {}
    private closeStream = () => {}
    private cancelled = false

    public abort() {
        if (this.cancelled) return
        this.cancelled = true
        try {
            this.abortController.abort()
        } catch {}
        this.closeStream()
    }

    public async start(values: SSEValues) {
        this.abortController = new AbortController()
        this.closeStream = () => {}
        this.cancelled = false
        const compatibilityKey = getCompatibilityKey(values.endpoint, values.body)
        let requestBody =
            values.method === 'POST'
                ? applyRequestCompatibilityActions(
                      values.body,
                      getCachedCompatibilityActions(compatibilityKey)
                  )
                : values.body

        try {
            for (let attempt = 0; attempt <= maxCompatibilityRetries; attempt++) {
                const body = values.method === 'POST' ? { body: requestBody } : {}
                const res = await fetch(values.endpoint, {
                    signal: this.abortController.signal,
                    method: values.method,
                    headers: values.headers,
                    ...body,
                })
                if (res.status !== 200 || !res.body) {
                    const errorText = await res.text()
                    const adjustment =
                        values.method === 'POST' &&
                        (res.status === 400 || res.status === 422) &&
                        attempt < maxCompatibilityRetries
                            ? adaptRequestBodyForAPIError(requestBody, errorText)
                            : undefined
                    if (adjustment && !this.cancelled) {
                        cacheCompatibilityAction(compatibilityKey, adjustment.action)
                        requestBody = adjustment.body
                        Logger.warn(formatCompatibilityRetry(adjustment.action))
                        continue
                    }
                    if (this.cancelled) return

                    const errorMessage = extractAPIErrorMessage(errorText)
                    // Path only (no query string) so a token in the URL is not logged.
                    Logger.error(`Status ${res.status} from ${values.endpoint.split('?')[0]}`)
                    Logger.error(errorMessage ?? errorText)
                    this.onError(errorMessage)
                    return
                }

                const reader = res.body.getReader()
                this.closeStream = () => {
                    this.cancelled = true
                    reader.cancel().catch(() => {})
                }

                const decoder = new TextDecoder()
                const parser = new EventStreamParser()
                let streamedAdjustment: ReturnType<typeof adaptRequestBodyForAPIError>
                let streamedError: string | undefined
                let heldEvents: string[] = []
                let heldText = ''
                let providerErrorConfirmed = false

                const emitOrInspect = (item: string) => {
                    if (streamedAdjustment || streamedError || this.cancelled) return

                    const directError = extractStreamError(item)
                    if (directError) {
                        streamedAdjustment =
                            values.method === 'POST' && attempt < maxCompatibilityRetries
                                ? adaptRequestBodyForAPIError(requestBody, item)
                                : undefined
                        if (!streamedAdjustment) streamedError = directError
                        return
                    }

                    const eventText = extractStreamEventText(item)
                    if (!providerErrorConfirmed && heldEvents.length === 0) {
                        const normalized = eventText.trimStart().toLowerCase()
                        const prefix = providerErrorPrefix.toLowerCase()
                        if (
                            normalized &&
                            (prefix.startsWith(normalized) || normalized.startsWith(prefix))
                        ) {
                            heldEvents.push(item)
                            heldText += eventText
                            providerErrorConfirmed = normalized.startsWith(prefix)
                            streamedAdjustment =
                                providerErrorConfirmed && attempt < maxCompatibilityRetries
                                    ? adaptRequestBodyForAPIError(requestBody, heldText)
                                    : undefined
                            return
                        }
                        this.onEvent(item)
                        return
                    }

                    heldEvents.push(item)
                    heldText += eventText
                    const normalized = heldText.trimStart().toLowerCase()
                    const prefix = providerErrorPrefix.toLowerCase()
                    if (!providerErrorConfirmed) {
                        if (prefix.startsWith(normalized)) return
                        if (!normalized.startsWith(prefix)) {
                            heldEvents.forEach((event) => this.onEvent(event))
                            heldEvents = []
                            heldText = ''
                            return
                        }
                        providerErrorConfirmed = true
                    }

                    streamedAdjustment =
                        attempt < maxCompatibilityRetries
                            ? adaptRequestBodyForAPIError(requestBody, heldText)
                            : undefined
                }

                let bufferedText = ''
                while (!streamedAdjustment && !streamedError && !this.cancelled) {
                    const { value, done } = await reader.read()
                    if (done) {
                        if (!values.buffered) {
                            parser.push(decoder.decode(), true, emitOrInspect)
                            break
                        }
                        bufferedText += decoder.decode()
                        const whole = bufferedText.trim()
                        let isJSON = false
                        try {
                            JSON.parse(whole)
                            isJSON = true
                        } catch {}
                        // A server that ignored stream:false still sends SSE; parse it as such.
                        if (isJSON) emitOrInspect(whole)
                        else parser.push(bufferedText, true, emitOrInspect)
                        break
                    }
                    const chunk = decoder.decode(value, { stream: true })
                    if (values.buffered) bufferedText += chunk
                    else parser.push(chunk, false, emitOrInspect)
                }

                if (streamedAdjustment && !this.cancelled) {
                    reader.cancel().catch(() => {})
                    cacheCompatibilityAction(compatibilityKey, streamedAdjustment.action)
                    requestBody = streamedAdjustment.body
                    Logger.warn(formatCompatibilityRetry(streamedAdjustment.action))
                    continue
                }
                if (streamedError && !this.cancelled) {
                    reader.cancel().catch(() => {})
                    Logger.error(streamedError)
                    this.onError(streamedError)
                    return
                }
                if (providerErrorConfirmed && !this.cancelled) {
                    const message = extractAPIErrorMessage(heldText) ?? heldText.trim()
                    Logger.error(message)
                    this.onError(message || undefined)
                    return
                }
                heldEvents.forEach((event) => this.onEvent(event))
                return
            }
        } catch (e) {
            if (this.abortController.signal.aborted) {
                Logger.debug('Abort caught')
            } else {
                Logger.error('Request Failed: ' + e)
                this.onError(e instanceof Error ? e.message : undefined)
            }
        } finally {
            this.onClose()
        }
    }

    public setOnEvent(callback: (data: string) => void) {
        this.onEvent = callback
    }

    public setOnError(callback: (message?: string) => void) {
        this.onError = callback
    }

    public setOnClose(callback: () => void) {
        this.onClose = callback
    }
}

/** Parses both SSE records and the line-delimited JSON returned by some providers. */
class EventStreamParser {
    private buffer = ''
    private dataLines: string[] = []

    public push(chunk: string, eof: boolean, emit: (data: string) => void) {
        this.buffer += chunk
        let lineStart = 0

        for (let index = 0; index < this.buffer.length; index++) {
            const character = this.buffer[index]
            if (character !== '\n' && character !== '\r') continue
            // A trailing CR may be the first half of CRLF in the next network chunk.
            if (character === '\r' && index + 1 === this.buffer.length && !eof) break

            this.processLine(this.buffer.slice(lineStart, index), emit)
            if (character === '\r' && this.buffer[index + 1] === '\n') index++
            lineStart = index + 1
        }

        this.buffer = this.buffer.slice(lineStart)
        if (!eof) return

        if (this.buffer.length > 0) this.processLine(this.buffer, emit)
        this.buffer = ''
        this.dispatchSSE(emit)
    }

    private processLine(line: string, emit: (data: string) => void) {
        if (line === '') {
            this.dispatchSSE(emit)
            return
        }

        // NDJSON is only recognized outside an in-progress SSE event.
        if (this.dataLines.length === 0 && line.trimStart().startsWith('{')) {
            const candidate = line.trim()
            try {
                JSON.parse(candidate)
                emit(candidate)
                return
            } catch {}
        }

        if (line.startsWith(':')) return
        const colonIndex = line.indexOf(':')
        const field = colonIndex === -1 ? line : line.slice(0, colonIndex)
        if (field !== 'data') return

        let value = colonIndex === -1 ? '' : line.slice(colonIndex + 1)
        // The SSE grammar removes at most one optional space, not all whitespace.
        if (value.startsWith(' ')) value = value.slice(1)
        this.dataLines.push(value)
    }

    private dispatchSSE(emit: (data: string) => void) {
        if (this.dataLines.length === 0) return
        const data = this.dataLines.join('\n')
        this.dataLines = []
        if (data !== '[DONE]') emit(data)
    }
}

const getCompatibilityKey = (endpoint: string, body: string) => {
    try {
        const request = JSON.parse(body)
        const model = typeof request?.model === 'string' ? request.model : ''
        return `${endpoint}\n${model}`
    } catch {
        return endpoint
    }
}

const getCachedCompatibilityActions = (key: string) => {
    const entry = compatibilityCache.get(key)
    if (!entry) return []
    const now = Date.now()
    if (entry.expiresAt <= now) {
        compatibilityCache.delete(key)
        return []
    }

    // Reinsertion makes Map iteration order an inexpensive LRU list.
    compatibilityCache.delete(key)
    compatibilityCache.set(key, { ...entry, expiresAt: now + compatibilityCacheTTL })
    return entry.actions
}

const cacheCompatibilityAction = (key: string, action: RequestCompatibilityAction) => {
    const now = Date.now()
    for (const [cachedKey, entry] of compatibilityCache) {
        if (entry.expiresAt <= now) compatibilityCache.delete(cachedKey)
    }

    const actions = compatibilityCache.get(key)?.actions ?? []
    const nextActions = actions.some(
        (item) => item.parameter === action.parameter && item.replacement === action.replacement
    )
        ? actions
        : [...actions, action]

    compatibilityCache.delete(key)
    compatibilityCache.set(key, { actions: nextActions, expiresAt: now + compatibilityCacheTTL })
    while (compatibilityCache.size > maxCompatibilityCacheEntries) {
        const oldestKey = compatibilityCache.keys().next().value as string | undefined
        if (oldestKey === undefined) break
        compatibilityCache.delete(oldestKey)
    }
}

const formatCompatibilityRetry = (action: RequestCompatibilityAction) => {
    if (action.replacement) {
        return `Retrying with "${action.replacement}" instead of unsupported "${action.parameter}"`
    }
    return `Retrying without unsupported API parameter "${action.parameter}"`
}

const extractStreamEventText = (event: string) => {
    try {
        const data = JSON.parse(event)
        const content =
            data?.choices?.[0]?.delta?.content ??
            data?.choices?.[0]?.message?.content ??
            data?.choices?.[0]?.text
        return typeof content === 'string' ? content : ''
    } catch {
        return ''
    }
}

const extractStreamError = (event: string) => {
    try {
        const data = JSON.parse(event)
        if (!data?.error) return undefined
        return (
            extractAPIErrorMessage(event) ?? (typeof data.error === 'string' ? data.error : event)
        )
    } catch {
        return undefined
    }
}
