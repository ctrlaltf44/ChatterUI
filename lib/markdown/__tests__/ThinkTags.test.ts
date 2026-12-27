import { buildThinkRules, buildUnclosedThinkRules } from '../ThinkTags'

const pruneThinking = (text: string) =>
    [...buildThinkRules(), ...buildUnclosedThinkRules()].reduce(
        (current, rule) => current.replace(rule.macro, rule.value),
        text
    )

describe('thinking output rules', () => {
    test('removes closed thinking while preserving the response', () => {
        expect(pruneThinking('<think>drafting an answer</think>Final answer')).toBe('Final answer')
    })

    test('hides an unfinished thinking block while streaming', () => {
        expect(pruneThinking('<think>still drafting')).toBe('')
    })

    test('removes multiple thinking blocks', () => {
        expect(pruneThinking('<think>one</think>Hello<think>two</think> world')).toBe('Hello world')
    })
})
