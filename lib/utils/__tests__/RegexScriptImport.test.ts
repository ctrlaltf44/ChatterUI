declare const describe: any
declare const test: any
declare const expect: any
declare const jest: any

jest.mock('expo-crypto', () => ({
    randomUUID: () => 'test-generated-id',
}))

const { parseRegexScriptImport, splitSillyTavernRegex } =
    require('../RegexScriptImport') as typeof import('../RegexScriptImport')

describe('RegexScriptImport', () => {
    test('imports a SillyTavern script and separates regex literal flags', () => {
        const result = parseRegexScriptImport({
            id: 'original-id',
            scriptName: 'Clean output',
            findRegex: '/foo\\/bar/gi',
            replaceString: 'baz',
            trimStrings: [' '],
            placement: [2],
            disabled: false,
            markdownOnly: false,
            promptOnly: false,
            minDepth: 1,
            maxDepth: null,
        })

        expect(result.formats).toEqual(['sillytavern'])
        expect(result.scripts).toEqual([
            {
                id: 'test-generated-id',
                name: 'Clean output',
                enabled: true,
                find: 'foo\\/bar',
                replace: 'baz',
                flags: 'gi',
                placements: ['assistant_output'],
                trimStrings: [' '],
                substituteMacros: true,
                minDepth: 1,
                maxDepth: undefined,
            },
        ])
    })

    test('maps SillyTavern display and prompt ephemerality without mutating messages', () => {
        const result = parseRegexScriptImport({
            scriptName: 'Ephemeral',
            findRegex: 'status',
            replaceString: '',
            trimStrings: [],
            placement: [1, 2],
            markdownOnly: true,
            promptOnly: true,
        })

        expect(result.scripts[0].placements).toEqual(['display', 'prompt'])
        expect(result.scripts[0].flags).toBe('')
    })

    test('imports arrays and reports unsupported SillyTavern placements', () => {
        const result = parseRegexScriptImport([
            {
                scriptName: 'Input',
                findRegex: '/x/g',
                placement: [1, 3, 5, 6],
            },
            {
                scriptName: 'Output',
                findRegex: '/y/i',
                placement: [2, 5],
            },
        ])

        expect(result.scripts.map((script) => script.placements)).toEqual([
            ['user_input'],
            ['assistant_output'],
        ])
        expect(result.unsupportedSillyTavernPlacements).toEqual([3, 5, 6])
    })

    test('imports ChatterUI scripts with fresh IDs', () => {
        const result = parseRegexScriptImport({
            id: 'existing-id',
            name: 'Native',
            enabled: false,
            find: 'one',
            replace: 'two',
            flags: 'm',
            placements: ['display'],
            trimStrings: [],
            substituteMacros: false,
        })

        expect(result.formats).toEqual(['chatterui'])
        expect(result.scripts[0]).toMatchObject({
            id: 'test-generated-id',
            name: 'Native',
            enabled: false,
            flags: 'm',
            placements: ['display'],
            substituteMacros: false,
        })
    })

    test('rejects files that are not regex exports', () => {
        expect(() => parseRegexScriptImport({ prompts: [] })).toThrow(
            'Script 1 is not a recognized regex script'
        )
        expect(() => parseRegexScriptImport([])).toThrow(
            'The file does not contain any regex scripts'
        )
    })

    test('leaves bare regex strings untouched', () => {
        expect(splitSillyTavernRegex('foo/bar')).toEqual({ find: 'foo/bar', flags: '' })
    })

    test('rejects nested and overlapping quantified groups', () => {
        const script = (find: string) => ({
            name: 'Unsafe',
            find: find,
            replace: '',
            flags: 'g',
            placements: ['display'],
        })

        expect(() => parseRegexScriptImport(script('(a+)+'))).toThrow(
            'nested or ambiguous quantified groups'
        )
        expect(() => parseRegexScriptImport(script('(a|aa)+'))).toThrow(
            'nested or ambiguous quantified groups'
        )
        expect(() => parseRegexScriptImport(script('(ab|cd){2,}'))).toThrow(
            'nested or ambiguous quantified groups'
        )
    })
})
