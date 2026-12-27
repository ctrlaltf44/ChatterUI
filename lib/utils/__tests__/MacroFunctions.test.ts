import { applyMacroFunctions, MacroVariableStore } from '@lib/utils/MacroFunctions'

const createStore = (): MacroVariableStore => {
    const local: Record<string, string> = {}
    const global: Record<string, string> = {}
    return {
        get: (name, isGlobal) => (isGlobal ? global : local)[name] ?? '',
        set: (name, value, isGlobal) => {
            ;(isGlobal ? global : local)[name] = value
        },
    }
}

describe('applyMacroFunctions', () => {
    test('resolves nested variable, random and conditional macros', () => {
        const ctx = { variables: createStore(), random: () => 0.99 }
        const text =
            '{{setvar::mood::{{random::calm,angry}}}}{{// hidden}}Mood: {{getvar::mood}} ' +
            '{{if::{{equals::{{getvar::mood}}::angry}}::grr::ok}} {{addvar::hp::5}}{{addvar::hp::-2}}HP {{getvar::hp}}'
        expect(applyMacroFunctions(text, ctx)).toBe('Mood: angry grr HP 3')
    })

    test('leaves unknown macros intact and keeps pick stable', () => {
        const ctx = { variables: createStore(), pickSeed: '7' }
        const once = applyMacroFunctions('{{char}} {{pick::a::b::c}} {{roll:d1}}', ctx)
        expect(once).toMatch(/^\{\{char\}\} [abc] 1$/)
        expect(applyMacroFunctions('{{char}} {{pick::a::b::c}} {{roll:d1}}', ctx)).toBe(once)
    })
})
