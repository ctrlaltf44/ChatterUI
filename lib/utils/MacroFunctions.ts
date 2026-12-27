// SillyTavern-style function macros: {{random}}, {{pick}}, {{roll}}, variables,
// {{trim}}, comments and simple conditionals. Resolved innermost-first so
// macros can nest, e.g. {{setvar::mood::{{random::calm,angry}}}}.

export type MacroVariableStore = {
    get: (name: string, global?: boolean) => string
    set: (name: string, value: string, global?: boolean) => void
}

export type MacroFunctionContext = {
    variables: MacroVariableStore
    // Seed for {{pick}} so it stays stable for the same chat and text.
    pickSeed?: string
    random?: () => number
}

const MAX_STEPS = 1000
const INNERMOST = /\{\{((?:(?!\{\{|\}\}).)*)\}\}/s

const splitArgs = (body: string) => {
    if (body.includes('::')) return body.split('::')
    const colon = body.indexOf(':')
    return colon === -1 ? [body] : [body.slice(0, colon), body.slice(colon + 1)]
}

const listOptions = (args: string[]) => {
    if (args.length > 2) return args.slice(1)
    const raw = args[1] ?? ''
    // Commas split options unless escaped as \,
    return raw.split(/(?<!\\),/).map((item) => item.replaceAll('\\,', ',').trim())
}

const hash = (text: string) => {
    let h = 2166136261
    for (let i = 0; i < text.length; i++) {
        h ^= text.charCodeAt(i)
        h = Math.imul(h, 16777619)
    }
    return h >>> 0
}

const rollDice = (formula: string, random: () => number) => {
    const match =
        formula.trim().match(/^(\d*)d(\d+)([+-]\d+)?$/i) ?? formula.trim().match(/^(\d+)$/)
    if (!match) return undefined
    if (match.length === 2) return String(Math.floor(random() * Number(match[1])) + 1)
    const count = Math.min(Number(match[1] || 1), 100)
    const sides = Number(match[2])
    if (!sides) return undefined
    let total = Number(match[3] ?? 0)
    for (let i = 0; i < count; i++) total += Math.floor(random() * sides) + 1
    return String(total)
}

const toNumber = (value: string) => {
    const n = Number(value.trim())
    return Number.isFinite(n) ? n : 0
}

const evaluate = (
    body: string,
    ctx: MacroFunctionContext,
    pickIndex: () => number
): string | undefined => {
    if (body.startsWith('//')) return ''
    const args = splitArgs(body)
    const name = args[0].trim().toLowerCase()
    const random = ctx.random ?? Math.random
    const vars = ctx.variables

    switch (name) {
        case 'random': {
            if (args.length < 2) return undefined
            const options = listOptions(args)
            return options[Math.floor(random() * options.length)] ?? ''
        }
        case 'pick': {
            if (args.length < 2) return undefined
            const options = listOptions(args)
            const seed = hash(`${ctx.pickSeed ?? ''}:${pickIndex()}:${options.join(',')}`)
            return options[seed % options.length] ?? ''
        }
        case 'roll':
            return args.length < 2 ? undefined : rollDice(args[1], random)
        case 'setvar':
        case 'setglobalvar':
            vars.set(args[1] ?? '', args.slice(2).join('::'), name === 'setglobalvar')
            return ''
        case 'getvar':
        case 'getglobalvar':
            return vars.get(args[1] ?? '', name === 'getglobalvar')
        case 'addvar':
        case 'addglobalvar': {
            const global = name === 'addglobalvar'
            const current = vars.get(args[1] ?? '', global)
            const delta = args.slice(2).join('::')
            const isNumeric = current.trim() !== '' && Number.isFinite(Number(current))
            const next =
                (isNumeric || current === '') && Number.isFinite(Number(delta))
                    ? String(toNumber(current) + toNumber(delta))
                    : current + delta
            vars.set(args[1] ?? '', next, global)
            return ''
        }
        case 'incvar':
        case 'decvar':
        case 'incglobalvar':
        case 'decglobalvar': {
            const global = name.includes('global')
            const step = name.startsWith('inc') ? 1 : -1
            const next = String(toNumber(vars.get(args[1] ?? '', global)) + step)
            vars.set(args[1] ?? '', next, global)
            return next
        }
        case 'if': {
            // {{if::condition::then::else}} - true when condition is non-empty and not 0/false
            const condition = (args[1] ?? '').trim()
            const truthy = !!condition && condition !== '0' && condition.toLowerCase() !== 'false'
            return truthy ? (args[2] ?? '') : (args[3] ?? '')
        }
        case 'equals':
            return args.length < 3 ? undefined : args[1].trim() === args[2].trim() ? 'true' : ''
        case 'reverse':
            return args.length < 2 ? undefined : [...args.slice(1).join('::')].reverse().join('')
        case 'newline':
            return '\n'
        case 'noop':
            return ''
        default:
            return undefined
    }
}

export const applyMacroFunctions = (text: string, ctx: MacroFunctionContext) => {
    if (!text.includes('{{')) return text
    let output = text
    let pickCount = 0
    const pickIndex = () => pickCount++
    // Unknown macros are swapped for placeholders so the loop can reach outer ones.
    const preserved: string[] = []

    for (let step = 0; step < MAX_STEPS; step++) {
        const match = INNERMOST.exec(output)
        if (!match) break
        const result = evaluate(match[1], ctx, pickIndex)
        const replacement =
            result === undefined ? `\u0000${preserved.push(match[0]) - 1}\u0000` : result
        output =
            output.slice(0, match.index) + replacement + output.slice(match.index + match[0].length)
    }

    output = output.replace(/\u0000(\d+)\u0000/g, (_, index) => preserved[Number(index)])
    // {{trim}} removes surrounding newlines, matching SillyTavern.
    return output.replace(/\s*\{\{trim\}\}\s*/gi, '')
}
