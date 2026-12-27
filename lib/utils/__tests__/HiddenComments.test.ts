import { stripHiddenComments } from '../HiddenComments'

describe('stripHiddenComments', () => {
    test('hides HTML-style author notes', () => {
        expect(stripHiddenComments('Visible <!-- hidden --> text')).toBe('Visible  text')
        expect(stripHiddenComments('Visible <!- hidden -!> text')).toBe('Visible  text')
    })

    test('hides bracketed author notes without changing surrounding prose', () => {
        expect(stripHiddenComments('Greeting\n[(#Secret direction.)]\nAfter')).toBe(
            'Greeting\n\nAfter'
        )
    })

    test('hides an unfinished bracketed note while text is streaming', () => {
        expect(stripHiddenComments('Greeting\n[(#Secret direction still streaming')).toBe(
            'Greeting\n'
        )
    })

    test('hides Markdown hidden-link author notes', () => {
        expect(stripHiddenComments("Greeting\n[](#'Secret direction with (parentheses).')")).toBe(
            'Greeting\n'
        )
        expect(stripHiddenComments('Greeting\n[](#"Another secret direction.")')).toBe('Greeting\n')
    })

    test('hides an unfinished Markdown hidden-link note while streaming', () => {
        expect(stripHiddenComments("Greeting\n[](#'Secret direction still streaming")).toBe(
            'Greeting\n'
        )
    })

    test('does not hide ordinary parenthetical or bracketed text', () => {
        expect(stripHiddenComments('Visible [note] (aside) [(ordinary)]')).toBe(
            'Visible [note] (aside) [(ordinary)]'
        )
    })
})
