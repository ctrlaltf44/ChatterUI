import type { ChatterUIThinkingFormat } from '@lib/utils/SillyTavernPreset'

export type ThinkTag = {
    open: RegExp | string
    close: string
}

export const thinkTags = [
    {
        open: /^<think\b[^>]*>/,
        close: '</think>',
    },
    {
        open: /^<\|channel>thought/,
        close: '<channel|>',
    },
    {
        open: /^<seed:think>/,
        close: '</seed:think>',
    },
] satisfies ThinkTag[]

function escapeRegex(str: string) {
    return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

export function buildThinkTags(formats: ChatterUIThinkingFormat[] = []) {
    const customTags = formats
        .filter((format) => format.enabled && format.open_tag.trim() && format.close_tag.trim())
        .map((format) => ({
            open: format.open_tag.trim(),
            close: format.close_tag.trim(),
        }))

    return [...thinkTags, ...customTags]
}

const getOpenSource = (tag: ThinkTag) =>
    tag.open instanceof RegExp ? tag.open.source.replace(/^\^/, '') : escapeRegex(tag.open)

export function buildThinkRules(formats: ChatterUIThinkingFormat[] = []) {
    return buildThinkTags(formats).map((tag) => ({
        macro: new RegExp(`${getOpenSource(tag)}[\\s\\S]*?${escapeRegex(tag.close)}`, 'g'),
        value: '',
    }))
}

export function buildUnclosedThinkRules(formats: ChatterUIThinkingFormat[] = []) {
    return buildThinkTags(formats).map((tag) => ({
        macro: new RegExp(`${getOpenSource(tag)}[\\s\\S]*$`, 'g'),
        value: '',
    }))
}
