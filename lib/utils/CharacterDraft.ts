import { z } from 'zod'

const tagsSchema = z.preprocess((value) => {
    if (Array.isArray(value)) return value
    if (typeof value === 'string') {
        return value
            .split(',')
            .map((item) => item.trim())
            .filter(Boolean)
    }
    return []
}, z.array(z.string()))

export const characterDraftSchema = z.object({
    name: z.string().default(''),
    description: z.string().default(''),
    personality: z.string().default(''),
    scenario: z.string().default(''),
    first_mes: z.string().default(''),
    mes_example: z.string().default(''),
    creator_notes: z.string().default(''),
    system_prompt: z.string().default(''),
    post_history_instructions: z.string().default(''),
    tags: tagsSchema.default([]),
})

const draftTextFields = [
    'name',
    'description',
    'personality',
    'scenario',
    'first_mes',
    'mes_example',
    'creator_notes',
    'system_prompt',
    'post_history_instructions',
] as const

export const characterDraftUpdateSchema = z.object({
    updates: characterDraftSchema.partial(),
})

export const characterDraftEditSchema = z.object({
    field: z.enum(draftTextFields),
    find: z.string().min(1),
    replace: z.string().default(''),
    all: z.boolean().default(false),
})

// Models reliably treat edits as field-scoped tools and commonly emit:
// {"edits":{"description":[{"find":"...","replace":"..."}]}}
// Accept that preferred shape plus the older flat array shape.
const normalizeCharacterDraftEdits = (value: unknown): unknown => {
    if (Array.isArray(value)) return value
    if (!value || typeof value !== 'object') return value

    const edits: unknown[] = []
    for (const [field, rawOperations] of Object.entries(value)) {
        if (!draftTextFields.includes(field as (typeof draftTextFields)[number])) continue
        const operations = Array.isArray(rawOperations) ? rawOperations : [rawOperations]
        for (const operation of operations) {
            if (!operation || typeof operation !== 'object') continue
            edits.push({ ...operation, field: field })
        }
    }
    return edits
}

const characterDraftEditsSchema = z.preprocess(
    normalizeCharacterDraftEdits,
    z.array(characterDraftEditSchema)
)

export const characterGreetingOpSchema = z.discriminatedUnion('action', [
    z.object({
        action: z.literal('edit'),
        index: z.number().int().min(0),
        find: z.string().min(1),
        replace: z.string().default(''),
        all: z.boolean().default(false),
    }),
    z.object({
        action: z.literal('rewrite'),
        index: z.number().int().min(0),
        text: z.string().min(1),
    }),
    z.object({
        action: z.literal('add'),
        text: z.string().min(1),
    }),
    z.object({
        action: z.literal('remove'),
        index: z.number().int().min(0),
    }),
])

export const characterDraftRevisionSchema = z.object({
    updates: characterDraftSchema.partial().default({}),
    edits: characterDraftEditsSchema.default([]),
    greeting_ops: z.array(characterGreetingOpSchema).default([]),
    set_tags: tagsSchema.optional(),
    // Greeting regeneration is opt-in. Omission leaves existing greetings untouched.
    regenerate_greetings: z.boolean().optional(),
})

const characterCardV2DraftSchema = z.object({
    spec: z.literal('chara_card_v2'),
    spec_version: z.literal('2.0'),
    data: characterDraftSchema,
})

export type CharacterDraft = z.infer<typeof characterDraftSchema>
export type CharacterDraftUpdates = z.infer<typeof characterDraftUpdateSchema>['updates']
export type CharacterDraftEdit = z.infer<typeof characterDraftEditSchema>
export type CharacterGreetingOp = z.infer<typeof characterGreetingOpSchema>
export type CharacterDraftRevision = z.infer<typeof characterDraftRevisionSchema>

export const emptyCharacterDraft = (): CharacterDraft => ({
    name: '',
    description: '',
    personality: '',
    scenario: '',
    first_mes: '',
    mes_example: '',
    creator_notes: '',
    system_prompt: '',
    post_history_instructions: '',
    tags: [],
})

export const normalizeCharacterDraft = (draft: Partial<CharacterDraft>): CharacterDraft => {
    const parsed = characterDraftSchema.safeParse(draft)
    if (!parsed.success) return { ...emptyCharacterDraft(), ...draft, tags: draft.tags ?? [] }
    return parsed.data
}

export const applyCharacterDraftUpdates = (
    draft: CharacterDraft,
    updates: CharacterDraftUpdates
): CharacterDraft => normalizeCharacterDraft({ ...draft, ...updates })

const stripMarkdownFence = (text: string) => {
    const trimmed = text.trim()
    const match = trimmed.match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
    return match?.[1]?.trim() ?? trimmed
}

const extractJsonObject = (text: string) => {
    const stripped = stripMarkdownFence(text)
    const first = stripped.indexOf('{')
    const last = stripped.lastIndexOf('}')
    if (first === -1 || last === -1 || last <= first) return stripped
    return stripped.slice(first, last + 1)
}

export const parseCharacterDraftResponse = (text: string): CharacterDraft => {
    const value = JSON.parse(extractJsonObject(text))
    const card = characterCardV2DraftSchema.safeParse(value)
    if (card.success) return card.data.data

    const parsed = characterDraftSchema.safeParse(value)
    if (!parsed.success) throw parsed.error
    return parsed.data
}

export const parseCharacterDraftUpdateResponse = (text: string): CharacterDraftUpdates => {
    const value = JSON.parse(extractJsonObject(text))
    const card = characterCardV2DraftSchema.safeParse(value)
    if (card.success) return card.data.data

    const update = characterDraftUpdateSchema.safeParse(value)
    if (update.success) return update.data.updates

    const flat = characterDraftSchema.partial().safeParse(value)
    if (!flat.success) throw flat.error
    return flat.data
}

export const parseCharacterDraftRevisionResponse = (text: string): CharacterDraftRevision => {
    const value = JSON.parse(extractJsonObject(text))
    const card = characterCardV2DraftSchema.safeParse(value)
    if (card.success)
        return { updates: card.data.data, edits: [], greeting_ops: [], regenerate_greetings: true }

    if (
        value &&
        typeof value === 'object' &&
        ('updates' in value || 'edits' in value || 'greeting_ops' in value || 'set_tags' in value)
    ) {
        const revision = characterDraftRevisionSchema.safeParse(value)
        if (!revision.success) throw revision.error
        return revision.data
    }

    const flat = characterDraftSchema.partial().safeParse(value)
    if (!flat.success) throw flat.error
    // Legacy full-updates responses keep the old regenerate-everything behavior.
    return { updates: flat.data, edits: [], greeting_ops: [], regenerate_greetings: true }
}

const escapeRegExp = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const buildFlexibleFindPattern = (find: string, global: boolean) => {
    const tokens = find.trim().split(/\s+/).filter(Boolean)
    if (tokens.length === 0) return
    return new RegExp(tokens.map(escapeRegExp).join('\\s+'), global ? 'g' : undefined)
}

type FindReplaceOp = { find: string; replace: string; all: boolean }

const applyEditToText = (text: string, edit: FindReplaceOp): string | undefined => {
    if (text.includes(edit.find)) {
        return edit.all
            ? text.split(edit.find).join(edit.replace)
            : text.replace(edit.find, () => edit.replace)
    }
    // Whitespace-tolerant fallback: models often normalize spacing or line breaks.
    const pattern = buildFlexibleFindPattern(edit.find, edit.all)
    if (!pattern?.test(text)) return
    pattern.lastIndex = 0
    return text.replace(pattern, () => edit.replace)
}

const isNoopUpdate = (draft: CharacterDraft, field: string, value: unknown) => {
    if (field === 'tags')
        return (
            Array.isArray(value) &&
            JSON.stringify(value.map((tag) => String(tag).trim())) ===
                JSON.stringify(draft.tags.map((tag) => tag.trim()))
        )
    const current = draft[field as (typeof draftTextFields)[number]]
    return (
        typeof value === 'string' && typeof current === 'string' && value.trim() === current.trim()
    )
}

export type ResolvedCharacterRevision = {
    updates: CharacterDraftUpdates
    greetings: string[]
    greetingsChanged: boolean
    failedEdits: CharacterDraftEdit[]
    failedGreetingOps: CharacterGreetingOp[]
}

export const resolveCharacterRevision = (
    draft: CharacterDraft,
    greetings: string[],
    revision: CharacterDraftRevision
): ResolvedCharacterRevision => {
    const updates: CharacterDraftUpdates = {
        ...revision.updates,
        ...(revision.set_tags ? { tags: revision.set_tags } : {}),
    }
    const failedEdits: CharacterDraftEdit[] = []

    // Drop restated-but-unchanged fields so a lazy full-card dump collapses to the
    // actual diff instead of counting as a full rewrite.
    for (const key of Object.keys(updates) as (keyof CharacterDraftUpdates)[]) {
        if (isNoopUpdate(draft, key, updates[key])) delete updates[key]
    }

    for (const edit of revision.edits) {
        const current = updates[edit.field] ?? draft[edit.field] ?? ''
        const next = applyEditToText(current, edit)
        if (next === undefined) {
            failedEdits.push(edit)
            continue
        }
        updates[edit.field] = next
    }

    // Sweep edits that reproduced identical text.
    for (const key of Object.keys(updates) as (keyof CharacterDraftUpdates)[]) {
        if (isNoopUpdate(draft, key, updates[key])) delete updates[key]
    }

    // Greeting operations target original indices; adds append, removes apply last.
    const entries = greetings.map((text) => ({ text: text, deleted: false }))
    const added: string[] = []
    const failedGreetingOps: CharacterGreetingOp[] = []

    for (const op of revision.greeting_ops) {
        if (op.action === 'add') {
            added.push(op.text)
            continue
        }
        const entry = entries[op.index]
        if (!entry || entry.deleted) {
            failedGreetingOps.push(op)
            continue
        }
        if (op.action === 'remove') {
            entry.deleted = true
            continue
        }
        if (op.action === 'rewrite') {
            entry.text = op.text
            continue
        }
        const next = applyEditToText(entry.text, op)
        if (next === undefined) {
            failedGreetingOps.push(op)
            continue
        }
        entry.text = next
    }

    const resolvedGreetings = [
        ...entries.filter((entry) => !entry.deleted).map((entry) => entry.text),
        ...added,
    ]
    const greetingsChanged = JSON.stringify(resolvedGreetings) !== JSON.stringify(greetings)

    const attemptedOps = revision.edits.length + revision.greeting_ops.length
    const succeededOps =
        attemptedOps - failedEdits.length - failedGreetingOps.length + Object.keys(updates).length
    if (attemptedOps > 0 && succeededOps === 0)
        throw new Error('None of the requested edit operations matched the current card text')

    return {
        updates: updates,
        greetings: resolvedGreetings,
        greetingsChanged: greetingsChanged,
        failedEdits: failedEdits,
        failedGreetingOps: failedGreetingOps,
    }
}

const commonPrefixLength = (a: string, b: string) => {
    const limit = Math.min(a.length, b.length)
    let index = 0
    while (index < limit && a[index] === b[index]) index++
    return index
}

const commonSuffixLength = (a: string, b: string, maxLength: number) => {
    const limit = Math.min(a.length, b.length, maxLength)
    let index = 0
    while (index < limit && a[a.length - 1 - index] === b[b.length - 1 - index]) index++
    return index
}

const LAZY_UPDATE_MIN_FIELD_LENGTH = 160
const LAZY_UPDATE_SIMILARITY_THRESHOLD = 0.5
const LAZY_UPDATE_WORD_OVERLAP_THRESHOLD = 0.6

const contentWords = (text: string) => {
    const words = text.toLowerCase().match(/[\p{L}\p{N}]{4,}/gu) ?? []
    const counts = new Map<string, number>()
    for (const word of words) counts.set(word, (counts.get(word) ?? 0) + 1)
    return { counts: counts, total: words.length }
}

// Multiset word overlap: paraphrased dumps keep most of the original vocabulary
// even when every sentence is reworded, while genuine restructures do not.
const wordOverlapRatio = (a: string, b: string) => {
    const wordsA = contentWords(a)
    const wordsB = contentWords(b)
    if (wordsA.total === 0 || wordsB.total === 0) return 0
    let shared = 0
    for (const [word, countA] of wordsA.counts) {
        const countB = wordsB.counts.get(word)
        if (countB) shared += Math.min(countA, countB)
    }
    return shared / Math.max(wordsA.total, wordsB.total)
}

// The user must literally ask for a rewrite before a full-field replacement of
// substantial text is allowed. Everything else must arrive as find/replace edits.
export const instructionRequestsRewrite = (instruction: string) =>
    /\b(re-?writ\w*|re-?do\w*|re-?work\w*|re-?creat\w*|re-?generat\w*|overhaul\w*|from scratch|start over|start again|completely new|brand new|replace (the |his |her |their |its )?(entire|whole|full)|new (description|personality|scenario|greeting|first message|example)s?\b)/i.test(
        instruction
    )

export const buildCharacterRevisionOutputContract = (instruction: string) =>
    instructionRequestsRewrite(instruction)
        ? [
              'This instruction explicitly requests a full rewrite. For only the fields the user named for complete rewriting, the full-field tool is allowed:',
              '{"updates":{"description":"complete replacement description"}}',
              'Use field-scoped edits for every smaller change and for every field not explicitly requested as a full rewrite.',
          ].join('\n')
        : [
              'PATCH MODE IS ENFORCED FOR THIS REQUEST.',
              'The "updates" key is invalid. Return only field-scoped edits, greeting_ops, set_tags, or regenerate_greetings as described above.',
              'Preferred edit shape: {"edits":{"description":[{"find":"exact current text","replace":"new text"}]}}',
          ].join('\n')

// A "lazy" update is a full-field rewrite whose text mostly restates the current
// field, meaning it should have been expressed as find/replace edits. Detected by
// shared prefix/suffix and by vocabulary overlap (which catches paraphrased dumps).
// When allowFullRewrites is false, any full replacement of a substantial field is
// flagged regardless of similarity: rewrites must be explicitly requested.
export const detectLazyFieldUpdates = (
    draft: CharacterDraft,
    updates: CharacterDraftUpdates,
    options?: { allowFullRewrites?: boolean }
): string[] => {
    const allowFullRewrites = options?.allowFullRewrites ?? true
    const lazy: string[] = []
    for (const field of draftTextFields) {
        const next = updates[field]
        const current = draft[field]
        if (typeof next !== 'string' || typeof current !== 'string') continue
        if (current.trim() === next.trim()) continue
        // Patch mode has no full-field text tool. This applies to short fields and
        // names too; they can all be changed through exact find/replace edits.
        if (!allowFullRewrites) {
            lazy.push(field)
            continue
        }
        if (field === 'name') continue
        if (current.length < LAZY_UPDATE_MIN_FIELD_LENGTH) continue
        const prefix = commonPrefixLength(current, next)
        const suffix = commonSuffixLength(
            current,
            next,
            Math.min(current.length, next.length) - prefix
        )
        const similarity = (prefix + suffix) / Math.max(current.length, next.length)
        if (
            similarity >= LAZY_UPDATE_SIMILARITY_THRESHOLD ||
            wordOverlapRatio(current, next) >= LAZY_UPDATE_WORD_OVERLAP_THRESHOLD
        )
            lazy.push(field)
    }
    return lazy
}

// Compatibility wrapper for field-only revisions.
export const resolveCharacterDraftRevision = (
    draft: CharacterDraft,
    revision: CharacterDraftRevision
): { updates: CharacterDraftUpdates; failedEdits: CharacterDraftEdit[] } => {
    const resolved = resolveCharacterRevision(draft, [], revision)
    return { updates: resolved.updates, failedEdits: resolved.failedEdits }
}

type JSONStringFragment = {
    value: string
    end: number
    complete: boolean
}

const decodeJSONStringFragment = (raw: string) => {
    let decoded = ''

    for (let index = 0; index < raw.length; index++) {
        const char = raw[index]
        if (char !== '\\') {
            decoded += char
            continue
        }

        const escape = raw[index + 1]
        if (escape === undefined) break

        switch (escape) {
            case '"':
            case '\\':
            case '/':
                decoded += escape
                index++
                break
            case 'b':
                decoded += '\b'
                index++
                break
            case 'f':
                decoded += '\f'
                index++
                break
            case 'n':
                decoded += '\n'
                index++
                break
            case 'r':
                decoded += '\r'
                index++
                break
            case 't':
                decoded += '\t'
                index++
                break
            case 'u': {
                const hex = raw.slice(index + 2, index + 6)
                if (hex.length < 4) return decoded
                if (!/^[0-9a-f]{4}$/i.test(hex)) {
                    decoded += escape
                    index++
                    break
                }
                decoded += String.fromCharCode(parseInt(hex, 16))
                index += 5
                break
            }
            default:
                decoded += escape
                index++
                break
        }
    }

    return decoded
}

const readJSONString = (text: string, start: number): JSONStringFragment => {
    for (let index = start; index < text.length; index++) {
        const char = text[index]
        if (char === '\\') {
            index++
            continue
        }
        if (char === '"') {
            return {
                value: decodeJSONStringFragment(text.slice(start, index)),
                end: index + 1,
                complete: true,
            }
        }
    }

    return {
        value: decodeJSONStringFragment(text.slice(start)),
        end: text.length,
        complete: false,
    }
}

const skipWhitespace = (text: string, start: number) => {
    let index = start
    while (index < text.length && /\s/.test(text[index])) index++
    return index
}

const findJSONValueStart = (text: string, key: string, opening: '"' | '[') => {
    for (let index = 0; index < text.length; index++) {
        if (text[index] !== '"') continue

        const token = readJSONString(text, index + 1)
        if (!token.complete) return
        index = token.end - 1
        if (token.value !== key) continue

        let cursor = skipWhitespace(text, token.end)
        if (text[cursor] !== ':') continue
        cursor = skipWhitespace(text, cursor + 1)
        if (text[cursor] === opening) return cursor + 1
    }
}

const parseStreamingTags = (text: string): string[] | undefined => {
    const start = findJSONValueStart(text, 'tags', '[')
    if (start === undefined) return

    const tags: string[] = []
    let index = start

    while (index < text.length) {
        index = skipWhitespace(text, index)
        if (text[index] === ']') return tags
        if (text[index] === ',') {
            index++
            continue
        }
        if (text[index] !== '"') return tags

        const tag = readJSONString(text, index + 1)
        tags.push(tag.value)
        if (!tag.complete) return tags
        index = tag.end
    }

    return tags
}

const parseStreamingFields = (text: string): Partial<CharacterDraft> => {
    const draft: Partial<CharacterDraft> = {}

    for (const key of draftTextFields) {
        const start = findJSONValueStart(text, key, '"')
        if (start === undefined) continue
        draft[key] = readJSONString(text, start).value
    }

    const tags = parseStreamingTags(text)
    if (tags) draft.tags = tags

    return draft
}

export const parsePartialCharacterDraftResponse = (text: string): Partial<CharacterDraft> => {
    try {
        return parseCharacterDraftResponse(text)
    } catch {
        return parseStreamingFields(stripMarkdownFence(text))
    }
}

export const parsePartialCharacterDraftUpdateResponse = (text: string): CharacterDraftUpdates => {
    try {
        return parseCharacterDraftUpdateResponse(text)
    } catch {
        return parseStreamingFields(stripMarkdownFence(text))
    }
}
