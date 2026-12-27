import {
    buildCharacterRevisionOutputContract,
    detectLazyFieldUpdates,
    emptyCharacterDraft,
    instructionRequestsRewrite,
    parseCharacterDraftResponse,
    parseCharacterDraftRevisionResponse,
    parseCharacterDraftUpdateResponse,
    parsePartialCharacterDraftResponse,
    parsePartialCharacterDraftUpdateResponse,
    resolveCharacterDraftRevision,
    resolveCharacterRevision,
} from '../CharacterDraft'

const v2Card = {
    spec: 'chara_card_v2',
    spec_version: '2.0',
    data: {
        name: 'Amber',
        description: 'A bookstore owner.',
        personality: 'Warm and energetic.',
        scenario: 'Late-night inventory shift.',
        first_mes: 'The last box lands on the counter.',
        mes_example: '',
        creator_notes: 'All characters are adults.',
        system_prompt: '',
        post_history_instructions: '',
        alternate_greetings: ['Another opening'],
        tags: ['adult', 'bookstore'],
        creator: 'Tester',
        character_version: '2',
    },
}

describe('complete character draft parsing', () => {
    test('parses a complete Character Card V2 generation response', () => {
        expect(parseCharacterDraftResponse(JSON.stringify(v2Card))).toEqual({
            name: 'Amber',
            description: 'A bookstore owner.',
            personality: 'Warm and energetic.',
            scenario: 'Late-night inventory shift.',
            first_mes: 'The last box lands on the counter.',
            mes_example: '',
            creator_notes: 'All characters are adults.',
            system_prompt: '',
            post_history_instructions: '',
            tags: ['adult', 'bookstore'],
        })
    })

    test('uses a complete Character Card V2 response as revision fields', () => {
        expect(parseCharacterDraftUpdateResponse(JSON.stringify(v2Card))).toEqual({
            name: 'Amber',
            description: 'A bookstore owner.',
            personality: 'Warm and energetic.',
            scenario: 'Late-night inventory shift.',
            first_mes: 'The last box lands on the counter.',
            mes_example: '',
            creator_notes: 'All characters are adults.',
            system_prompt: '',
            post_history_instructions: '',
            tags: ['adult', 'bookstore'],
        })
    })

    test('keeps legacy flat generation and partial update responses compatible', () => {
        expect(
            parseCharacterDraftResponse(
                '{"name":"Legacy","description":"Flat card","tags":["legacy"]}'
            )
        ).toMatchObject({
            name: 'Legacy',
            description: 'Flat card',
            tags: ['legacy'],
        })
        expect(
            parseCharacterDraftUpdateResponse('{"updates":{"scenario":"Updated scenario"}}')
        ).toEqual({
            scenario: 'Updated scenario',
        })
        expect(parseCharacterDraftUpdateResponse('{"first_mes":"Flat update"}')).toEqual({
            first_mes: 'Flat update',
        })
    })
})

describe('character draft revision parsing and edits', () => {
    const draft = {
        ...emptyCharacterDraft(),
        description: 'A tired space medic with a dry sense of humor. She hates paperwork.',
        personality: 'Dry, dry wit. Dry humor everywhere.',
    }

    test('parses updates plus edits with the greeting flag', () => {
        const revision = parseCharacterDraftRevisionResponse(
            '{"updates":{"scenario":"New scenario"},"edits":[{"field":"description","find":"hates paperwork","replace":"loves paperwork"}],"regenerate_greetings":false}'
        )
        expect(revision.updates).toEqual({ scenario: 'New scenario' })
        expect(revision.edits).toHaveLength(1)
        expect(revision.regenerate_greetings).toBe(false)
    })

    test('leaves regenerate_greetings undefined when omitted', () => {
        const revision = parseCharacterDraftRevisionResponse(
            '{"edits":[{"field":"description","find":"dry","replace":"wry"}]}'
        )
        expect(revision.regenerate_greetings).toBeUndefined()
    })

    test('applies a single replacement edit', () => {
        const revision = parseCharacterDraftRevisionResponse(
            '{"edits":[{"field":"description","find":"hates paperwork","replace":"loves paperwork"}]}'
        )
        const { updates, failedEdits } = resolveCharacterDraftRevision(draft, revision)
        expect(failedEdits).toHaveLength(0)
        expect(updates.description).toBe(
            'A tired space medic with a dry sense of humor. She loves paperwork.'
        )
    })

    test('accepts field-scoped edit tools emitted by models', () => {
        const revision = parseCharacterDraftRevisionResponse(
            '{"edits":{"description":[{"find":"hates paperwork","replace":"loves paperwork"}],"personality":{"find":"Dry humor","replace":"Wry humor"}}}'
        )
        const { updates, failedEdits } = resolveCharacterDraftRevision(draft, revision)
        expect(failedEdits).toHaveLength(0)
        expect(updates.description).toContain('loves paperwork')
        expect(updates.personality).toBe('Dry, dry wit. Wry humor everywhere.')
    })

    test('applies the separate tag replacement tool', () => {
        const revision = parseCharacterDraftRevisionResponse('{"set_tags":["medic","space"]}')
        const { updates } = resolveCharacterDraftRevision(draft, revision)
        expect(updates.tags).toEqual(['medic', 'space'])
    })

    test('applies replace-all edits and sequential edits to the same field', () => {
        const revision = parseCharacterDraftRevisionResponse(
            '{"edits":[{"field":"personality","find":"Dry","replace":"Wry","all":true},{"field":"personality","find":"dry wit","replace":"wry wit"}]}'
        )
        const { updates, failedEdits } = resolveCharacterDraftRevision(draft, revision)
        expect(failedEdits).toHaveLength(0)
        expect(updates.personality).toBe('Wry, wry wit. Wry humor everywhere.')
    })

    test('tolerates whitespace differences in find text', () => {
        const revision = parseCharacterDraftRevisionResponse(
            '{"edits":[{"field":"description","find":"dry  sense of\\nhumor","replace":"deadpan sense of humor"}]}'
        )
        const { updates, failedEdits } = resolveCharacterDraftRevision(draft, revision)
        expect(failedEdits).toHaveLength(0)
        expect(updates.description).toContain('deadpan sense of humor')
    })

    test('reports unmatched edits without corrupting the field', () => {
        const revision = parseCharacterDraftRevisionResponse(
            '{"updates":{"scenario":"Kept"},"edits":[{"field":"description","find":"text that does not exist","replace":"x"}]}'
        )
        const { updates, failedEdits } = resolveCharacterDraftRevision(draft, revision)
        expect(failedEdits).toHaveLength(1)
        expect(updates.description).toBeUndefined()
        expect(updates.scenario).toBe('Kept')
    })

    test('throws when every edit misses and there are no updates', () => {
        const revision = parseCharacterDraftRevisionResponse(
            '{"edits":[{"field":"description","find":"totally absent","replace":"x"}]}'
        )
        expect(() => resolveCharacterDraftRevision(draft, revision)).toThrow()
    })

    test('treats a full V2 card response as a legacy full revision', () => {
        const revision = parseCharacterDraftRevisionResponse(JSON.stringify(v2Card))
        expect(revision.updates.name).toBe('Amber')
        expect(revision.edits).toHaveLength(0)
        expect(revision.regenerate_greetings).toBe(true)
    })

    test('drops updates that restate unchanged field text', () => {
        const revision = parseCharacterDraftRevisionResponse(
            JSON.stringify({
                updates: {
                    description: draft.description,
                    scenario: 'Actually new scenario',
                },
            })
        )
        const { updates } = resolveCharacterRevision(draft, [], revision)
        expect(updates.description).toBeUndefined()
        expect(updates.scenario).toBe('Actually new scenario')
    })

    test('edits do not treat replacement text as a regex pattern', () => {
        const dollarDraft = {
            ...emptyCharacterDraft(),
            description: 'She owes a debt.',
        }
        const revision = parseCharacterDraftRevisionResponse(
            '{"edits":[{"field":"description","find":"a debt","replace":"$100 & more"}]}'
        )
        const { updates } = resolveCharacterDraftRevision(dollarDraft, revision)
        expect(updates.description).toBe('She owes $100 & more.')
    })
})

describe('lazy full-rewrite detection', () => {
    const longDescription = Array.from(
        { length: 12 },
        (_, index) => `Sentence number ${index} about the character and their daily habits.`
    ).join(' ')
    const draft = {
        ...emptyCharacterDraft(),
        description: longDescription,
    }

    test('flags a full-field dump that changes one sentence', () => {
        const next = longDescription.replace(
            'Sentence number 6 about the character and their daily habits.',
            'A rewritten sixth sentence with different content here.'
        )
        expect(detectLazyFieldUpdates(draft, { description: next })).toEqual(['description'])
    })

    test('does not flag a genuine restructuring', () => {
        const next =
            'Completely different text, reorganized from scratch, sharing almost nothing with the original field content at all beyond the topic.'
        expect(detectLazyFieldUpdates(draft, { description: next })).toEqual([])
    })

    test('flags a paraphrased dump that rewords every sentence but keeps the vocabulary', () => {
        // Same content words, different sentence framing: no shared prefix/suffix,
        // but the vocabulary overlap gives it away.
        const next = Array.from(
            { length: 12 },
            (_, index) => `About the character and their daily habits: sentence number ${index}.`
        ).join(' ')
        expect(detectLazyFieldUpdates(draft, { description: next })).toEqual(['description'])
    })

    test('does not flag short fields or the name field', () => {
        const shortDraft = {
            ...emptyCharacterDraft(),
            name: 'Amber Rose',
            scenario: 'A short scenario line.',
        }
        expect(
            detectLazyFieldUpdates(shortDraft, {
                name: 'Amber Rosette',
                scenario: 'A short scenario line, extended.',
            })
        ).toEqual([])
    })

    test('identical restated text is not lazy (it is a no-op)', () => {
        expect(detectLazyFieldUpdates(draft, { description: longDescription })).toEqual([])
    })

    test('strict mode flags any substantial full replacement, even a genuine restructure', () => {
        const next =
            'Completely different text, reorganized from scratch, sharing almost nothing with the original field content at all beyond the topic.'
        expect(
            detectLazyFieldUpdates(draft, { description: next }, { allowFullRewrites: false })
        ).toEqual(['description'])
    })

    test('strict patch mode rejects full replacement even for short fields', () => {
        const shortDraft = { ...emptyCharacterDraft(), scenario: 'A short scenario line.' }
        expect(
            detectLazyFieldUpdates(
                shortDraft,
                { scenario: 'Something else entirely.' },
                { allowFullRewrites: false }
            )
        ).toEqual(['scenario'])
    })
})

describe('rewrite request detection', () => {
    test('first-request contract forbids full-field updates for a small change', () => {
        const contract = buildCharacterRevisionOutputContract(
            'insert transfer code A7-X99 after the existing code'
        )
        expect(contract).toContain('PATCH MODE IS ENFORCED')
        expect(contract).toContain('The "updates" key is invalid')
        expect(contract).toContain('{"edits":{"description"')
        expect(contract).not.toContain('{"updates":')
    })

    test('first-request contract exposes updates only for an explicit rewrite', () => {
        const contract = buildCharacterRevisionOutputContract(
            'rewrite the entire description from scratch'
        )
        expect(contract).toContain('{"updates":{"description"')
    })

    test.each([
        'rewrite the description',
        'redo her personality colder',
        'rework the scenario from scratch',
        'give him a completely new description',
        'start over on the first message',
        'regenerate the greeting',
    ])('detects an explicit rewrite request: %s', (instruction) => {
        expect(instructionRequestsRewrite(instruction)).toBe(true)
    })

    test.each([
        'change her hair to red',
        'fix the typo in the second paragraph',
        'make him a bit taller and grumpier',
        'she should use the transfer code A7-X99 instead',
    ])('does not misread a small change request: %s', (instruction) => {
        expect(instructionRequestsRewrite(instruction)).toBe(false)
    })
})

describe('greeting operations', () => {
    const draft = emptyCharacterDraft()
    const greetings = ['First alternate hello.', 'Second alternate hello.', 'Third one.']

    test('edits a single greeting in place', () => {
        const revision = parseCharacterDraftRevisionResponse(
            '{"greeting_ops":[{"action":"edit","index":1,"find":"Second alternate","replace":"Rewritten second"}]}'
        )
        const resolved = resolveCharacterRevision(draft, greetings, revision)
        expect(resolved.greetings).toEqual([
            'First alternate hello.',
            'Rewritten second hello.',
            'Third one.',
        ])
        expect(resolved.greetingsChanged).toBe(true)
        expect(resolved.failedGreetingOps).toHaveLength(0)
    })

    test('rewrites, adds, and removes greetings by original index', () => {
        const revision = parseCharacterDraftRevisionResponse(
            JSON.stringify({
                greeting_ops: [
                    { action: 'rewrite', index: 0, text: 'Brand new opener.' },
                    { action: 'remove', index: 2 },
                    { action: 'add', text: 'Appended greeting.' },
                ],
            })
        )
        const resolved = resolveCharacterRevision(draft, greetings, revision)
        expect(resolved.greetings).toEqual([
            'Brand new opener.',
            'Second alternate hello.',
            'Appended greeting.',
        ])
    })

    test('reports greeting ops that miss without breaking others', () => {
        const revision = parseCharacterDraftRevisionResponse(
            JSON.stringify({
                greeting_ops: [
                    { action: 'edit', index: 0, find: 'not present', replace: 'x' },
                    { action: 'remove', index: 99 },
                    { action: 'add', text: 'Still added.' },
                ],
            })
        )
        const resolved = resolveCharacterRevision(draft, greetings, revision)
        expect(resolved.failedGreetingOps).toHaveLength(2)
        expect(resolved.greetings).toEqual([...greetings, 'Still added.'])
    })

    test('greeting ops alone succeed with no field changes', () => {
        const revision = parseCharacterDraftRevisionResponse(
            '{"greeting_ops":[{"action":"remove","index":0}]}'
        )
        const resolved = resolveCharacterRevision(draft, greetings, revision)
        expect(Object.keys(resolved.updates)).toHaveLength(0)
        expect(resolved.greetings).toEqual(['Second alternate hello.', 'Third one.'])
    })
})

describe('partial character draft parsing', () => {
    test('streams the unfinished current text field', () => {
        expect(
            parsePartialCharacterDraftResponse(
                '{"name":"Ari","description":"A tired space medic with a dry'
            )
        ).toEqual({
            name: 'Ari',
            description: 'A tired space medic with a dry',
        })
    })

    test('decodes escapes while a field is still streaming', () => {
        expect(
            parsePartialCharacterDraftResponse('{"first_mes":"Hello\\nShe said: \\"Stay close')
        ).toEqual({
            first_mes: 'Hello\nShe said: "Stay close',
        })
    })

    test('waits for an unfinished escape sequence instead of displaying it', () => {
        expect(parsePartialCharacterDraftResponse('{"description":"Line one\\nLine two\\')).toEqual(
            {
                description: 'Line one\nLine two',
            }
        )
    })

    test('streams complete and unfinished tags', () => {
        expect(parsePartialCharacterDraftResponse('{"tags":["sci-fi","slow bu')).toEqual({
            tags: ['sci-fi', 'slow bu'],
        })
    })

    test('streams partial revision fields inside the updates object', () => {
        expect(
            parsePartialCharacterDraftUpdateResponse(
                '{"updates":{"scenario":"Now set on Mars during a dust'
            )
        ).toEqual({
            scenario: 'Now set on Mars during a dust',
        })
    })

    test('streams fields nested inside a Character Card V2 response', () => {
        expect(
            parsePartialCharacterDraftUpdateResponse(
                '{"spec":"chara_card_v2","spec_version":"2.0","data":{"name":"Amber","scenario":"Late-night inven'
            )
        ).toEqual({
            name: 'Amber',
            scenario: 'Late-night inven',
        })
    })

    test('does not mistake field-like text inside another value for a real field', () => {
        expect(
            parsePartialCharacterDraftResponse(
                '{"description":"She literally says \\"scenario\\": often","personality":"Cal'
            )
        ).toEqual({
            description: 'She literally says "scenario": often',
            personality: 'Cal',
        })
    })
})
