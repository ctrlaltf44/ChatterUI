import { randomUUID } from 'expo-crypto'

import type { RegexPlacement, RegexScript } from '@lib/hooks/TextFilter'

type JSONRecord = Record<string, unknown>

type ImportFormat = 'chatterui' | 'sillytavern'

export type RegexScriptImportResult = {
    scripts: RegexScript[]
    formats: ImportFormat[]
    unsupportedSillyTavernPlacements: number[]
}

const regexPlacementSet = new Set<RegexPlacement>([
    'display',
    'prompt',
    'user_input',
    'assistant_output',
])
const regexFlagPattern = /^[dgimsuvy]*$/
const hasUnsafeQuantifiedGroup = (pattern: string) => {
    const stack: number[] = []
    let inClass = false
    let escaped = false
    for (let index = 0; index < pattern.length; index++) {
        const character = pattern[index]
        if (escaped) {
            escaped = false
            continue
        }
        if (character === '\\') {
            escaped = true
            continue
        }
        if (character === '[') inClass = true
        else if (character === ']') inClass = false
        else if (!inClass && character === '(') stack.push(index)
        else if (!inClass && character === ')' && stack.length) {
            const start = stack.pop()!
            if (!/^(?:[+*?]|\{\d+(?:,\d*)?\})/.test(pattern.slice(index + 1))) continue
            const body = pattern.slice(start + 1, index)
            if (/(^|[^\\])\|/.test(body)) return true
            if (/(^|[^\\])(?:[+*?]|\{\d+(?:,\d*)?\})/.test(body)) return true
        }
    }
    return false
}
const getRegexSafetyError = (find: string, replace = '', flags = 'g') => {
    if (!find) return 'pattern is empty'
    if (find.length > 2000) return 'pattern exceeds 2000 characters'
    if (replace.length > 10000) return 'replacement exceeds 10000 characters'
    if (new Set(flags).size !== flags.length) return 'regex flags contain duplicates'
    if (hasUnsafeQuantifiedGroup(find)) {
        return 'nested or ambiguous quantified groups are not allowed'
    }
    if (/(?:\.\*|\.\+|\[[^\]]+\][+*])(?:[^|]{0,32})(?:\.\*|\.\+|\[[^\]]+\][+*])/.test(find)) {
        return 'multiple ambiguous quantifiers are not allowed'
    }
    try {
        new RegExp(find, flags)
    } catch {
        return 'pattern is not a valid regular expression'
    }
    return undefined
}

const isRecord = (value: unknown): value is JSONRecord => {
    return typeof value === 'object' && value !== null && !Array.isArray(value)
}

const requireString = (value: unknown, field: string, index: number) => {
    if (typeof value !== 'string') {
        throw new Error(`Script ${index + 1} has an invalid ${field}`)
    }
    return value
}

const requireName = (value: unknown, field: string, index: number) => {
    const name = requireString(value, field, index).trim()
    if (!name) throw new Error(`Script ${index + 1} has no name`)
    return name
}

const optionalStringArray = (value: unknown, field: string, index: number): string[] => {
    if (value === undefined) return []
    if (!Array.isArray(value) || value.some((item) => typeof item !== 'string')) {
        throw new Error(`Script ${index + 1} has an invalid ${field}`)
    }
    return value
}

const optionalDepth = (value: unknown, field: string, index: number) => {
    if (value === undefined || value === null) return undefined
    if (
        typeof value !== 'number' ||
        !Number.isFinite(value) ||
        !Number.isInteger(value) ||
        value < 0 ||
        value > 100000
    ) {
        throw new Error(`Script ${index + 1} has an invalid ${field}`)
    }
    return value
}

const isUnescapedSlash = (value: string, index: number) => {
    let slashCount = 0
    for (let cursor = index - 1; cursor >= 0 && value[cursor] === '\\'; cursor--) slashCount++
    return slashCount % 2 === 0
}

export const splitSillyTavernRegex = (value: string) => {
    if (!value.startsWith('/')) return { find: value, flags: '' }

    for (let index = value.length - 1; index > 0; index--) {
        if (value[index] !== '/' || !isUnescapedSlash(value, index)) continue
        const flags = value.slice(index + 1)
        if (!regexFlagPattern.test(flags)) continue
        return { find: value.slice(1, index), flags: flags }
    }

    return { find: value, flags: '' }
}

const parseNativeScript = (value: JSONRecord, index: number): RegexScript => {
    const placements = value.placements
    if (
        !Array.isArray(placements) ||
        placements.some(
            (placement) =>
                typeof placement !== 'string' || !regexPlacementSet.has(placement as RegexPlacement)
        )
    ) {
        throw new Error(`Script ${index + 1} has invalid placements`)
    }

    const flags = value.flags === undefined ? 'g' : requireString(value.flags, 'flags', index)
    if (!regexFlagPattern.test(flags)) {
        throw new Error(`Script ${index + 1} has invalid regex flags`)
    }

    const find = requireString(value.find, 'find regex', index)
    const replace =
        value.replace === undefined ? '' : requireString(value.replace, 'replacement', index)
    const safetyError = getRegexSafetyError(find, replace, flags)
    if (safetyError) throw new Error(`Script ${index + 1}: ${safetyError}`)
    const minDepth = optionalDepth(value.minDepth, 'minimum depth', index)
    const maxDepth = optionalDepth(value.maxDepth, 'maximum depth', index)
    if (minDepth !== undefined && maxDepth !== undefined && minDepth > maxDepth) {
        throw new Error(`Script ${index + 1} has minimum depth greater than maximum depth`)
    }

    return {
        id: randomUUID(),
        name: requireName(value.name, 'name', index),
        enabled: typeof value.enabled === 'boolean' ? value.enabled : true,
        find: find,
        replace: replace,
        flags: flags,
        placements: placements as RegexPlacement[],
        trimStrings: optionalStringArray(value.trimStrings, 'trim strings', index),
        substituteMacros:
            typeof value.substituteMacros === 'boolean' ? value.substituteMacros : true,
        minDepth: minDepth,
        maxDepth: maxDepth,
    }
}

const parseSillyTavernScript = (
    value: JSONRecord,
    index: number,
    unsupportedPlacements: Set<number>
): RegexScript => {
    const rawPlacements = value.placement
    if (
        !Array.isArray(rawPlacements) ||
        rawPlacements.some(
            (placement) => typeof placement !== 'number' || !Number.isInteger(placement)
        )
    ) {
        throw new Error(`Script ${index + 1} has invalid SillyTavern placements`)
    }

    const stPlacements = rawPlacements as number[]
    stPlacements
        .filter((placement) => ![0, 1, 2].includes(placement))
        .forEach((placement) => {
            unsupportedPlacements.add(placement)
        })

    const markdownOnly = value.markdownOnly === true
    const promptOnly = value.promptOnly === true
    const placements = new Set<RegexPlacement>()

    const hasMessagePlacement = stPlacements.includes(1) || stPlacements.includes(2)
    if (!markdownOnly && !promptOnly) {
        if (stPlacements.includes(1)) placements.add('user_input')
        if (stPlacements.includes(2)) placements.add('assistant_output')
    }
    if (stPlacements.includes(0) || (markdownOnly && hasMessagePlacement)) {
        placements.add('display')
    }
    if (promptOnly && (stPlacements.includes(0) || hasMessagePlacement)) {
        placements.add('prompt')
    }

    const rawRegex = requireString(value.findRegex, 'find regex', index)
    const { find, flags } = splitSillyTavernRegex(rawRegex)
    const replace =
        value.replaceString === undefined
            ? ''
            : requireString(value.replaceString, 'replacement', index)
    const safetyError = getRegexSafetyError(find, replace, flags)
    if (safetyError) throw new Error(`Script ${index + 1}: ${safetyError}`)
    const minDepth = optionalDepth(value.minDepth, 'minimum depth', index)
    const maxDepth = optionalDepth(value.maxDepth, 'maximum depth', index)
    if (minDepth !== undefined && maxDepth !== undefined && minDepth > maxDepth) {
        throw new Error(`Script ${index + 1} has minimum depth greater than maximum depth`)
    }

    return {
        id: randomUUID(),
        name: requireName(value.scriptName, 'script name', index),
        enabled: value.disabled !== true,
        find: find,
        replace: replace,
        flags: flags,
        placements: [...placements],
        trimStrings: optionalStringArray(value.trimStrings, 'trim strings', index),
        substituteMacros: true,
        minDepth: minDepth,
        maxDepth: maxDepth,
    }
}

export const parseRegexScriptImport = (input: unknown): RegexScriptImportResult => {
    const values = Array.isArray(input) ? input : [input]
    if (values.length === 0) throw new Error('The file does not contain any regex scripts')
    if (values.length > 100) throw new Error('A maximum of 100 regex scripts can be imported')

    const formats = new Set<ImportFormat>()
    const unsupportedPlacements = new Set<number>()
    const scripts = values.map((value, index) => {
        if (!isRecord(value)) throw new Error(`Script ${index + 1} is not an object`)

        if ('scriptName' in value || 'findRegex' in value || 'placement' in value) {
            formats.add('sillytavern')
            return parseSillyTavernScript(value, index, unsupportedPlacements)
        }
        if ('name' in value || 'find' in value || 'placements' in value) {
            formats.add('chatterui')
            return parseNativeScript(value, index)
        }
        throw new Error(`Script ${index + 1} is not a recognized regex script`)
    })

    return {
        scripts: scripts,
        formats: [...formats],
        unsupportedSillyTavernPlacements: [...unsupportedPlacements].sort((a, b) => a - b),
    }
}
