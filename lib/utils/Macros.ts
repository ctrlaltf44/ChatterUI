import { applyRegexScripts, useTextFilterStore } from '@lib/hooks/TextFilter'
import { MacroVariables } from '@lib/state/MacroVariables'
import { applyMacroFunctions } from '@lib/utils/MacroFunctions'

export type Macro = {
    macro: string | RegExp
    value: string
}

type ReplaceMacroOptions = {
    extraMacros?: Macro[]
}

const weekday = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']

const getDefaultMacros = () => {
    const time = new Date()
    let rules: Macro[] = [
        { macro: '{{time}}', value: time.toLocaleTimeString() },
        { macro: '{{date}}', value: time.toLocaleDateString() },
        { macro: '{{weekday}}', value: weekday[time.getDay()] },
    ]

    return rules
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

// Macros match regardless of case, like SillyTavern: {{User}}, {{CHAR}}, {{Time}}.
const toCaseInsensitive = (macro: string | RegExp) => {
    if (typeof macro === 'string') return new RegExp(escapeRegExp(macro), 'gi')
    const flags = new Set([...macro.flags, 'g', 'i'])
    return new RegExp(macro.source, [...flags].join(''))
}

export const replaceMacroBase = (
    text: string,
    options: ReplaceMacroOptions = { extraMacros: [] }
) => {
    let newtext: string = text
    const rules = [...getDefaultMacros(), ...(options?.extraMacros ?? [])]
    for (const rule of rules)
        newtext = newtext.replace(toCaseInsensitive(rule.macro), () => rule.value)
    newtext = applyMacroFunctions(newtext, {
        variables: MacroVariables,
        pickSeed: `${MacroVariables.scopeId ?? ''}`,
    })
    const filterState = useTextFilterStore.getState()
    if (!filterState.sendFilteredText) {
        newtext = applyRegexScripts(newtext, 'prompt', filterState.scripts).result
    }
    return newtext
}
