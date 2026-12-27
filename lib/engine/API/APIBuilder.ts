import { nativeApplicationVersion } from 'expo-application'

import { AppSettings, CLAUDE_VERSION } from '@lib/constants/GlobalValues'
import { SamplerID } from '@lib/constants/SamplerData'
import { SSEFetch } from '@lib/engine/SSEFetch'
import { Logger } from '@lib/state/Logger'
import { mmkv } from '@lib/storage/MMKV'
import { getNestedValue } from '@lib/utils/Parsing'
import { getInstructSpaceReplacement } from '@lib/utils/SillyTavernPreset'

import { APIConfiguration } from './APIBuilder.types'
import { buildContext, ContextBuilderParams } from './ContextBuilder'
import { buildRequest, RequestBuilderParams } from './RequestBuilder'

export interface APIBuilderParams
    extends ContextBuilderParams,
        Omit<RequestBuilderParams, 'prompt'> {
    onData: (data: string) => void
    onEnd: (data: string) => void
    onError?: (error: unknown) => void
    stopSequence: string[]
    stopGenerating: () => void
}

export const buildAndSendRequest = async ({
    apiConfig,
    apiValues,
    onData,
    onEnd,
    onError,
    instruct,
    samplers,
    character,
    user,
    messages,
    stopSequence,
    stopGenerating,
    chatTokenizer,
    tokenizer,
    messageLoader,
    maxLength,
    cache,
    chatId,
    includeLorebooks,
    standaloneTask,
    sillyTavernGenerationType,
}: APIBuilderParams) => {
    try {
        // Validate before prompt construction and again conceptually at this final
        // transport entry point, so imported/legacy state cannot reach a sender.
        const transportURL = parseTransportURL(apiValues.endpoint)
        if (!transportURL || !isAllowedTransportURL(transportURL)) {
            throw new Error('API endpoint must be a valid http(s) URL')
        }

        let payload: any = undefined
        const bypassContextLength = mmkv.getBoolean(AppSettings.BypassContextLength)
        const prompt = await buildContext({
            apiConfig,
            apiValues,
            instruct,
            character,
            user,
            messages,
            chatTokenizer,
            tokenizer,
            messageLoader,
            maxLength,
            cache,
            chatId,
            includeLorebooks,
            bypassContextLength,
            standaloneTask,
            sillyTavernGenerationType,
        })
        if (prompt === undefined) {
            Logger.errorToast(`Prompt construction failed`)
            stopGenerating()
            return
        }

        payload = await buildRequest({
            apiConfig,
            apiValues,
            samplers,
            instruct,
            prompt,
            stopSequence,
        })

        if (!payload) {
            Logger.errorToast(`Payload construction failed`)
            stopGenerating()
            return
        }

        // Horde has no stream flag; every other sender honors the Streaming sampler.
        const streaming =
            apiConfig.request.requestType !== 'stream' || samplers[SamplerID.STREAMING] !== false
        payload = setStreamFlag(payload, apiConfig.request.requestType, streaming)
        if (typeof payload !== 'string') payload = JSON.stringify(payload)

        if (mmkv.getBoolean(AppSettings.PrintContext)) {
            logProviderPayloadMetadata(payload)
        }

        let header: any = {}
        if (apiConfig.features.useKey) {
            const anthropicVersion =
                apiConfig.name === 'Claude' ? { 'anthropic-version': CLAUDE_VERSION } : {}

            header = {
                ...anthropicVersion,
                [apiConfig.request.authHeader]: apiConfig.request.authPrefix + apiValues.key,
            }
        }

        const response = responses[apiConfig.request.requestType]

        const rawStopFilter = createStreamStopFilter(stopSequence, onData)
        const spaceReplacement = getInstructSpaceReplacement(instruct)
        const spaceDecoder = createSpaceReplacementDecoder(spaceReplacement)
        let replacedSpaces = 0
        let normalSpaces = 0
        const stopFilter = {
            push: (text: string) => {
                if (spaceReplacement) {
                    replacedSpaces += text.split(spaceReplacement).length - 1
                    normalSpaces += text.split(' ').length - 1
                }
                rawStopFilter.push(spaceDecoder.push(text))
            },
            flush: () => {
                rawStopFilter.push(spaceDecoder.flush())
                rawStopFilter.flush()
                if (spaceReplacement) {
                    const code = spaceReplacement.codePointAt(0)!.toString(16).toUpperCase()
                    Logger.info(
                        `Space replacement: model sent ${replacedSpaces} U+${code.padStart(4, '0')} and ${normalSpaces} normal spaces`
                    )
                }
            },
        }

        const parseOutput = (
            event: any,
            pattern: string | string[],
            prefixThinkTag: boolean = false,
            prefixExitThink: boolean = false
        ) => {
            try {
                const data = getNestedValue(
                    typeof event === 'string' ? JSON.parse(event) : event,
                    pattern
                ) as string | null
                const text = data ?? ''
                if (text && prefixExitThink) stopFilter.push('</think>')
                if (text && prefixThinkTag) stopFilter.push('<think>')
                if (text) stopFilter.push(text)
                return !!text?.trim()
            } catch (e) {
                Logger.error(JSON.stringify(e))
            }
            return false
        }
        let inReasoning = false
        const isChatCompletions = apiConfig.request.completionType.type === 'chatCompletions'

        const handleEvent = (event: any) => {
            if (parseOutput(event, apiConfig.request.responseParsePattern, false, inReasoning)) {
                inReasoning = false
                return
            }
            const reasonPattern = apiConfig.request.reasoningParsePattern
            // do not prefix think tags on text completions
            if (
                reasonPattern &&
                isChatCompletions &&
                parseOutput(event, reasonPattern, !inReasoning)
            ) {
                inReasoning = true
            }
        }

        return response({
            endpoint: apiValues.endpoint,
            payload: payload,
            onEvent: streaming
                ? handleEvent
                : (event) => splitNonStreamEvent(event).forEach(handleEvent),
            buffered: !streaming,
            onEnd: (data) => {
                stopFilter.flush()
                onEnd(data)
            },
            onError: onError,
            header: header,
            stopGenerating: stopGenerating,
        })
    } catch (e) {
        Logger.errorToast('Completion failed: ' + e)
        onError?.(e)
        stopGenerating()
    }
}

const parseTransportURL = (value?: string) => {
    if (!value || value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value)) return undefined
    try {
        const url = new URL(value)
        if (!url.hostname || url.hostname.endsWith('.') || url.username || url.password) {
            return undefined
        }
        return url
    } catch {
        return undefined
    }
}

const isAllowedTransportURL = (url: URL) => url.protocol === 'https:' || url.protocol === 'http:'

const logProviderPayloadMetadata = (payload: string) => {
    let shape = 'text'
    try {
        const parsed = JSON.parse(payload)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            shape = `JSON fields: ${Object.keys(parsed).slice(0, 20).join(', ') || 'none'}`
        } else if (Array.isArray(parsed)) {
            shape = `JSON array (${parsed.length} items)`
        }
    } catch {}
    // Do not persist prompts, attachment base64, or message content. This bounded
    // diagnostic is enough to identify request-shape and truncation problems.
    Logger.info(`Provider payload metadata: ${payload.length} bytes; ${shape}`)
}

type KeyHeader = {
    [key: string]: string
}

type SenderParams = {
    endpoint: string
    payload: string
    header: KeyHeader
    onEnd: (data: string) => void
    onEvent: (event: any) => void
    onError?: (error: unknown) => void
    stopGenerating: () => void
    buffered?: boolean
}

const hordeResponse = (senderParams: SenderParams) => {
    const hordeURL = `https://aihorde.net/api/v2/`
    let generation_id = ''
    let aborted = false

    const abortFn = () => {
        aborted = true
        if (generation_id) {
            fetch(`${hordeURL}generate/text/status/${generation_id}`, {
                method: 'DELETE',
                headers: {
                    'Client-Agent': `ChatterUI:${nativeApplicationVersion}:https://github.com/Vali-98/ChatterUI`,
                    accept: 'application/json',
                    'Content-Type': 'application/json',
                },
            }).catch(Logger.error)
        }
        senderParams.stopGenerating()
    }

    const sendRequest = async () => {
        Logger.info(`Using Horde`)

        const request = await fetch(`${hordeURL}generate/text/async`, {
            method: 'POST',
            body: senderParams.payload,
            headers: {
                ...senderParams.header,
                'Client-Agent': `ChatterUI:${nativeApplicationVersion}:https://github.com/Vali-98/ChatterUI`,
                accept: 'application/json',
                'content-type': 'application/json',
            },
        })

        if (request.status === 401) {
            Logger.error(`Invalid API Key`)
            senderParams.stopGenerating()
            return
        }

        if (request.status !== 202) {
            Logger.error(`Horde Request failed.`)
            senderParams.stopGenerating()
            const body = await request.json()
            Logger.error(JSON.stringify(body))
            for (const e of body.errors) Logger.error(e)
            return
        }

        const body = await request.json()
        generation_id = body.id
        let result

        do {
            await new Promise((resolve) => setTimeout(resolve, 5000))
            if (aborted) return

            Logger.info(`Checking...`)
            const response = await fetch(`${hordeURL}generate/text/status/${generation_id}`, {
                method: 'GET',
                headers: {
                    'Client-Agent': `ChatterUI:${nativeApplicationVersion}:https://github.com/Vali-98/ChatterUI`,
                    accept: 'application/json',
                    'content-type': 'application/json',
                },
            })

            if (response.status === 400) {
                Logger.error(`Response failed.`)
                senderParams.stopGenerating()
                Logger.error((await response.json())?.message)
                return
            }

            result = await response.json()
        } while (!result.done)

        if (aborted) return
        if (result) senderParams.onEvent(result)
        senderParams.onEnd('')
        senderParams.stopGenerating()
    }
    sendRequest()

    return abortFn
}

const readableStreamResponse = async (senderParams: SenderParams) => {
    const sse = new SSEFetch()
    let closed = false

    const closeStream = (error?: unknown) => {
        if (closed) return
        closed = true
        Logger.debug('Running Close Stream')
        if (error !== undefined) senderParams.onError?.(error)
        else senderParams.onEnd('')
        senderParams.stopGenerating()
    }

    sse.setOnEvent((data) => {
        try {
            const a = JSON.parse(data)
            if (a?.error) {
                const message =
                    typeof a.error?.message === 'string' ? a.error.message : JSON.stringify(a.error)
                Logger.error(message)
                Logger.errorToast(`Generation failed: ${message.slice(0, 180)}`)
                closeStream(new Error(message))
                return
            }
        } catch {}
        if (!closed) senderParams.onEvent(data)
    })

    sse.setOnError((message) => {
        const detail = message?.trim().slice(0, 180)
        Logger.errorToast(detail ? `Generation failed: ${detail}` : 'Generation failed')
        closeStream(new Error(detail || 'Generation failed'))
    })

    sse.setOnClose(() => {
        Logger.info('Stream Closed')
        closeStream()
    })

    sse.start({
        buffered: senderParams.buffered,
        endpoint: senderParams.endpoint,
        body: senderParams.payload,
        method: 'POST',
        headers: {
            accept: 'application/json',
            'Content-Type': 'application/json',
            ...senderParams.header,
        },
    })

    return () => sse.abort()
}

// Turns the replacement character back into spaces. Astral characters can be
// split across two stream chunks, so a dangling high surrogate is held back.
export const createSpaceReplacementDecoder = (replacement: string | null) => {
    let pending = ''
    return {
        push: (text: string) => {
            if (!replacement) return text
            let data = pending + text
            pending = ''
            if (replacement.length === 2 && data.endsWith(replacement[0])) {
                pending = data.slice(-1)
                data = data.slice(0, -1)
            }
            return data.split(replacement).join(' ')
        },
        flush: () => {
            const rest = pending
            pending = ''
            return rest
        },
    }
}

export const createStreamStopFilter = (stopSequence: string[], emit: (text: string) => void) => {
    const stops = stopSequence.filter(Boolean)
    const retainedLength = Math.max(0, ...stops.map((stop) => stop.length - 1))
    let pending = ''
    let stopped = false

    return {
        push: (text: string) => {
            if (!text || stopped) return
            pending += text
            const stopIndex = stops.reduce((earliest, stop) => {
                const index = pending.indexOf(stop)
                return index >= 0 && (earliest < 0 || index < earliest) ? index : earliest
            }, -1)
            if (stopIndex >= 0) {
                if (stopIndex > 0) emit(pending.slice(0, stopIndex))
                pending = ''
                stopped = true
                return
            }
            const safeLength = pending.length - retainedLength
            if (safeLength > 0) {
                emit(pending.slice(0, safeLength))
                pending = pending.slice(safeLength)
            }
        },
        flush: () => {
            if (!stopped && pending) emit(pending)
            pending = ''
        },
    }
}

// Sets the provider stream flag to match the Streaming sampler, so turning
// streaming off actually requests a single JSON response.
const setStreamFlag = (
    payload: unknown,
    requestType: APIConfiguration['request']['requestType'],
    streaming: boolean
) => {
    if (requestType !== 'stream') return payload
    if (payload && typeof payload === 'object' && !Array.isArray(payload)) {
        return { ...(payload as Record<string, unknown>), stream: streaming }
    }
    if (typeof payload !== 'string') return payload
    try {
        const parsed = JSON.parse(payload)
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
            return JSON.stringify({ ...parsed, stream: streaming })
        }
    } catch {}
    throw new Error('Streaming APIs require a JSON object request payload')
}

// Rewrites a complete (non-stream) response into the delta shape the stream
// parse patterns expect, so every API template works with streaming off.
// Some servers ignore stream:false and stream anyway; those events pass through.
export const splitNonStreamEvent = (event: string): string[] => {
    let data: any
    try {
        data = JSON.parse(event)
    } catch {
        return [event]
    }
    if (!data || typeof data !== 'object') return [event]
    const choice = data.choices?.[0]
    if (choice?.message && !choice.delta) {
        const { content, reasoning, reasoning_content } = choice.message
        const events: string[] = []
        const reasoningText = reasoning_content ?? reasoning
        if (typeof reasoningText === 'string' && reasoningText) {
            events.push(
                JSON.stringify({
                    choices: [
                        {
                            delta: { reasoning: reasoningText, reasoning_content: reasoningText },
                        },
                    ],
                })
            )
        }
        if (typeof content === 'string' && content) {
            events.push(JSON.stringify({ choices: [{ delta: { content } }] }))
        }
        return events.length ? events : [event]
    }
    // Claude messages: content blocks of text and thinking.
    if (Array.isArray(data.content) && data.type === 'message') {
        const text = data.content
            .filter((block: any) => block?.type === 'text' && typeof block.text === 'string')
            .map((block: any) => block.text)
            .join('')
        return text ? [JSON.stringify({ delta: { text } })] : [event]
    }
    // Cohere v2 chat
    if (Array.isArray(data.message?.content)) {
        const text = data.message.content
            .filter((block: any) => typeof block?.text === 'string')
            .map((block: any) => block.text)
            .join('')
        return text ? [JSON.stringify({ delta: { message: { content: { text } } } })] : [event]
    }
    return [event]
}

const responses: Record<
    APIConfiguration['request']['requestType'],
    (params: SenderParams) => Promise<() => void> | (() => void)
> = {
    horde: hordeResponse,
    stream: readableStreamResponse,
}
