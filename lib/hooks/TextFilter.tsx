import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { Storage } from '@lib/enums/Storage'
import { Logger } from '@lib/state/Logger'
import { createMMKVStorage } from '@lib/storage/MMKV'

export type RegexPlacement = 'display' | 'prompt' | 'user_input' | 'assistant_output'

export type RegexScript = {
    id: string
    name: string
    enabled: boolean
    find: string
    replace: string
    flags: string
    placements: RegexPlacement[]
    trimStrings: string[]
    substituteMacros: boolean
    minDepth?: number
    maxDepth?: number
}

type TextFilterStateProps = {
    filter: string[]
    sendFilteredText: boolean
    scripts: RegexScript[]
    setFilter: (arr: string[]) => void
    setSendFilteredText: (b: boolean) => void
    setScripts: (scripts: RegexScript[]) => void
    upsertScript: (script: RegexScript) => void
    deleteScript: (id: string) => void
}

type RegexResult = {
    result: string
    found: boolean
}

const regexFlagSet = new Set(['d', 'g', 'i', 'm', 's', 'u', 'v', 'y'])
const MAX_PATTERN_LENGTH = 2000
const MAX_REPLACEMENT_LENGTH = 10000
const MAX_FILTER_INPUT_LENGTH = 100000
const MAX_SCRIPTS = 100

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
            const suffix = pattern.slice(index + 1)
            if (!/^(?:[+*?]|\{\d+(?:,\d*)?\})/.test(suffix)) continue
            const body = pattern.slice(start + 1, index)
            // Quantified alternation requires a full regex AST to prove branches
            // disjoint. Reject it conservatively; this includes (a|aa)+.
            if (/(^|[^\\])\|/.test(body)) return true
            // Any inner quantifier can multiply backtracking at the outer group.
            if (/(^|[^\\])(?:[+*?]|\{\d+(?:,\d*)?\})/.test(body)) return true
        }
    }
    return false
}

export const getRegexSafetyError = (find: string, replace = '', flags = 'g') => {
    if (!find) return 'pattern is empty'
    if (find.length > MAX_PATTERN_LENGTH) return `pattern exceeds ${MAX_PATTERN_LENGTH} characters`
    if (replace.length > MAX_REPLACEMENT_LENGTH) {
        return `replacement exceeds ${MAX_REPLACEMENT_LENGTH} characters`
    }
    if (new Set(flags).size !== flags.length) return 'regex flags contain duplicates'
    // Reject common catastrophic-backtracking forms. JavaScript regex execution
    // cannot be interrupted, so potentially exponential user patterns must not run.
    if (hasUnsafeQuantifiedGroup(find)) {
        return 'nested or ambiguous quantified groups are not allowed'
    }
    if (/(?:\.\*|\.\+|\[[^\]]+\][+*])(?:[^|]{0,32})(?:\.\*|\.\+|\[[^\]]+\][+*])/.test(find)) {
        return 'multiple ambiguous quantifiers are not allowed'
    }
    try {
        new RegExp(find, normalizeFlags(flags))
    } catch {
        return 'pattern is not a valid regular expression'
    }
    return undefined
}
const regexPlacementSet = new Set<RegexPlacement>([
    'display',
    'prompt',
    'user_input',
    'assistant_output',
])

const createId = () => `${Date.now()}-${Math.random().toString(36).slice(2)}`

export const createBlankRegexScript = (): RegexScript => ({
    id: createId(),
    name: 'New Regex Script',
    enabled: true,
    find: '',
    replace: '',
    flags: 'gis',
    placements: ['display', 'prompt'],
    trimStrings: [],
    substituteMacros: true,
})

const legacyPatternToScript = (pattern: string): RegexScript => ({
    id: createId(),
    name: pattern.length > 40 ? `${pattern.slice(0, 40)}...` : pattern || 'Hidden Text',
    enabled: true,
    find: pattern,
    replace: '',
    flags: 'gi',
    placements: ['display', 'prompt'],
    trimStrings: [],
    substituteMacros: true,
})

const normalizeFlags = (flags?: string) => {
    return [...new Set((flags ?? 'g').split('').filter((flag) => regexFlagSet.has(flag)))].join('')
}

const normalizeScript = (script: RegexScript): RegexScript => ({
    ...createBlankRegexScript(),
    ...script,
    find: typeof script.find === 'string' ? script.find.slice(0, MAX_PATTERN_LENGTH + 1) : '',
    replace:
        typeof script.replace === 'string'
            ? script.replace.slice(0, MAX_REPLACEMENT_LENGTH + 1)
            : '',
    flags: normalizeFlags(script.flags),
    placements: Array.isArray(script.placements)
        ? script.placements.filter((item): item is RegexPlacement =>
              regexPlacementSet.has(item as RegexPlacement)
          )
        : [],
    trimStrings: Array.isArray(script.trimStrings) ? script.trimStrings : [],
    substituteMacros: script.substituteMacros ?? true,
})

const expandReplacementGroups = (
    replace: string,
    match: string,
    groups: string[],
    namedGroups: Record<string, string>
) => {
    return replace
        .replace(/\$\$/g, '\u0000')
        .replace(/\$&/g, match)
        .replace(/\$(\d{1,2})/g, (_, index) => groups[Number(index) - 1] ?? '')
        .replace(/\$<([^>]+)>/g, (_, name) => namedGroups[name] ?? '')
        .replace(/\u0000/g, '$')
}

const getReplacement = (
    replace: string,
    match: string,
    groups: string[],
    namedGroups: Record<string, string>,
    offset: number,
    text: string
) => {
    return expandReplacementGroups(replace, match, groups, namedGroups)
        .replaceAll('{{match}}', match)
        .replaceAll('{{prefix}}', text.slice(0, offset))
        .replaceAll('{{suffix}}', text.slice(offset + match.length))
        .replace(/{{group::(\d+)}}/g, (_, index) => groups[Number(index) - 1] ?? '')
        .replace(/{{group::([^}]+)}}/g, (_, name) => namedGroups[name] ?? '')
}

const trimOutput = (text: string, trimStrings: string[]) => {
    let output = text
    for (const value of trimStrings) {
        if (!value) continue
        while (output.startsWith(value)) output = output.slice(value.length)
        while (output.endsWith(value)) output = output.slice(0, -value.length)
    }
    return output
}

export const applyRegexScripts = (
    inputString: string,
    placement: RegexPlacement,
    scripts = useTextFilterStore.getState().scripts,
    depth?: number
): RegexResult => {
    if (inputString.length > MAX_FILTER_INPUT_LENGTH) {
        Logger.warn('Regex filters skipped because input is too large')
        return { result: inputString, found: false }
    }
    let result = inputString
    let found = false

    for (const rawScript of scripts.slice(0, MAX_SCRIPTS)) {
        const script = normalizeScript(rawScript)
        if (!script.enabled || !script.find || !script.placements.includes(placement)) continue
        const isDepthLimited = script.minDepth !== undefined || script.maxDepth !== undefined
        // A bounded script must never leak into placements whose caller did not
        // provide message depth; silently treating every message as depth zero
        // would apply it to the wrong prompt content.
        if (isDepthLimited && depth === undefined) continue
        if (script.minDepth !== undefined && depth! < script.minDepth) continue
        if (script.maxDepth !== undefined && depth! > script.maxDepth) continue
        const safetyError = getRegexSafetyError(script.find, script.replace, script.flags)
        if (safetyError) {
            Logger.warn(`Regex script '${script.name}' skipped: ${safetyError}`)
            continue
        }

        try {
            const regex = new RegExp(script.find, normalizeFlags(script.flags))
            const previous = result
            result = result.replace(regex, (...args) => {
                const hasNamedGroups =
                    typeof args.at(-1) === 'object' &&
                    args.at(-1) !== null &&
                    !Array.isArray(args.at(-1))
                const namedGroups = hasNamedGroups ? (args.at(-1) as Record<string, string>) : {}
                const sourceIndex = hasNamedGroups ? -2 : -1
                const offsetIndex = hasNamedGroups ? -3 : -2
                const groupEnd = hasNamedGroups ? -3 : -2
                const match = String(args[0] ?? '')
                const offset = Number(args.at(offsetIndex) ?? 0)
                const source = String(args.at(sourceIndex) ?? result)
                const groups = args.slice(1, groupEnd).map((item) => String(item ?? ''))

                if (!script.substituteMacros) {
                    return expandReplacementGroups(script.replace, match, groups, namedGroups)
                }
                return getReplacement(script.replace, match, groups, namedGroups, offset, source)
            })
            result = trimOutput(result, script.trimStrings)
            found ||= result !== previous
        } catch (e) {
            Logger.warn(`Regex script '${script.name}' failed: ${e}`)
        }
    }

    return { result, found }
}

export const useTextFilterStore = create<TextFilterStateProps>()(
    persist(
        (set) => ({
            filter: [],
            sendFilteredText: true,
            scripts: [],
            setFilter: (arr) =>
                set({
                    filter: arr,
                    scripts: arr
                        .filter(
                            (item): item is string => typeof item === 'string' && item.length > 0
                        )
                        .map(legacyPatternToScript),
                }),
            setSendFilteredText: (b) => {
                set({ sendFilteredText: b })
            },
            setScripts: (scripts) =>
                set({
                    scripts: scripts.slice(0, MAX_SCRIPTS).map(normalizeScript),
                    filter: scripts
                        .slice(0, MAX_SCRIPTS)
                        .map((script) => script.find)
                        .filter(Boolean),
                }),
            upsertScript: (script) =>
                set((state) => {
                    const normalized = normalizeScript(script)
                    const exists = state.scripts.some((item) => item.id === normalized.id)
                    const scripts = exists
                        ? state.scripts.map((item) =>
                              item.id === normalized.id ? normalized : item
                          )
                        : [...state.scripts, normalized]
                    return {
                        scripts: scripts,
                        filter: scripts.map((item) => item.find).filter(Boolean),
                    }
                }),
            deleteScript: (id) =>
                set((state) => {
                    const scripts = state.scripts.filter((item) => item.id !== id)
                    return {
                        scripts: scripts,
                        filter: scripts.map((item) => item.find).filter(Boolean),
                    }
                }),
        }),
        {
            name: Storage.TextFilter,
            version: 2,
            storage: createMMKVStorage(),
            migrate: (persistedState: any) => {
                const filter = Array.isArray(persistedState?.filter) ? persistedState.filter : []
                const scripts = Array.isArray(persistedState?.scripts)
                    ? persistedState.scripts.map(normalizeScript)
                    : filter
                          .filter(
                              (item: unknown): item is string =>
                                  typeof item === 'string' && item.length > 0
                          )
                          .map(legacyPatternToScript)

                return {
                    ...persistedState,
                    filter: filter,
                    scripts: scripts,
                    sendFilteredText: persistedState?.sendFilteredText ?? true,
                }
            },
        }
    )
)

export const useTextFilter = (inputString: string): RegexResult => {
    const scripts = useTextFilterStore((state) => state.scripts)
    return applyRegexScripts(inputString, 'display', scripts)
}
