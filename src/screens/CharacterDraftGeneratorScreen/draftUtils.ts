import { CharacterReferenceImage } from '@lib/engine/CharacterTaskChat'
import { CharacterTaskSession } from '@lib/engine/Inference'
import { CharacterCardData } from '@lib/state/Characters'
import {
    CharacterDraft,
    CharacterDraftUpdates,
    normalizeCharacterDraft,
} from '@lib/utils/CharacterDraft'
import { convertToFormatInstruct } from '@lib/utils/TextFormat'

export type DraftField = keyof CharacterDraft
export type DraftMode = 'new' | 'fork' | 'edit'
export type GreetingStyle = 'distinct' | 'variations' | 'mix'
export type DraftTaskTarget = 'primary' | 'revision'

export type DraftTask =
    | {
          kind: 'generate'
          target: DraftTaskTarget
          mode: Exclude<DraftMode, 'edit'>
          userPrompt: string
          sourceDraft?: CharacterDraft
          alternateGreetings: string[]
          referenceImage?: CharacterReferenceImage
          session?: CharacterTaskSession
      }
    | {
          kind: 'revise'
          target: DraftTaskTarget
          draft: CharacterDraft
          instruction: string
          clearRequest: boolean
          alternateGreetings: string[]
          session?: CharacterTaskSession
      }

export type DraftHistory = {
    past: CharacterDraft[]
    present?: CharacterDraft
    future: CharacterDraft[]
}

export const textFields: { key: DraftField; label: string; lines: number }[] = [
    { key: 'name', label: 'Name', lines: 1 },
    { key: 'description', label: 'Description', lines: 7 },
    { key: 'personality', label: 'Personality', lines: 7 },
    { key: 'scenario', label: 'Scenario', lines: 6 },
    { key: 'first_mes', label: 'First Greeting', lines: 10 },
    { key: 'mes_example', label: 'Example Dialogue', lines: 7 },
    { key: 'creator_notes', label: 'Creator Notes', lines: 5 },
    { key: 'system_prompt', label: 'System Prompt Override', lines: 5 },
    { key: 'post_history_instructions', label: 'Post-History Instructions', lines: 5 },
]

export const sameDraft = (a?: CharacterDraft, b?: CharacterDraft) =>
    JSON.stringify(a) === JSON.stringify(b)

export const cardToDraft = (card: NonNullable<CharacterCardData>): CharacterDraft =>
    normalizeCharacterDraft({
        name: card.name,
        description: card.description,
        personality: card.personality,
        scenario: card.scenario,
        first_mes: card.first_mes,
        mes_example: card.mes_example,
        creator_notes: card.creator_notes,
        system_prompt: card.system_prompt,
        post_history_instructions: card.post_history_instructions,
        tags: card.tags.map((item) => item.tag.tag),
    })

export const getMode = (mode?: string): DraftMode => {
    if (mode === 'fork' || mode === 'edit') return mode
    return 'new'
}

export const draftToExistingCard = (
    draft: CharacterDraft,
    card: NonNullable<CharacterCardData>,
    alternateGreetings: string[]
): NonNullable<CharacterCardData> => {
    const existingTags = new Map(card.tags.map((item) => [item.tag.tag, item]))
    return {
        ...card,
        name: draft.name,
        description: draft.description,
        personality: draft.personality,
        scenario: draft.scenario,
        first_mes: draft.first_mes,
        mes_example: draft.mes_example,
        creator_notes: draft.creator_notes,
        system_prompt: draft.system_prompt,
        post_history_instructions: draft.post_history_instructions,
        tags: draft.tags.map(
            (tag) =>
                existingTags.get(tag) ?? {
                    tag_id: -1,
                    tag: {
                        id: -1,
                        tag: tag,
                    },
                }
        ),
        alternate_greetings: alternateGreetings.map((greeting, index) => ({
            ...(card.alternate_greetings[index] ?? {
                id: -1,
                character_id: card.id,
            }),
            greeting: greeting,
        })),
    }
}

export const hasDraftUpdates = (updates: Partial<CharacterDraft>) => Object.keys(updates).length > 0

export const greetingStyleDescription: Record<GreetingStyle, string> = {
    distinct: 'Make every greeting a genuinely different scene or premise.',
    variations: 'Keep one opening premise, but vary its details, mood, and approach.',
    mix: 'Mix distinct scenarios with a few meaningful variations.',
}

export const buildNewCharacterBrief = ({
    request,
    relationship,
    premise,
    toneAndBoundaries,
    greetingCount,
    greetingStyle,
    hasReferenceImage,
}: {
    request: string
    relationship: string
    premise: string
    toneAndBoundaries: string
    greetingCount: number
    greetingStyle: GreetingStyle
    hasReferenceImage: boolean
}) =>
    [
        'Character concept:',
        request.trim(),
        relationship.trim() ? `{{user}} relationship to {{char}}:\n${relationship.trim()}` : '',
        premise.trim() ? `Opening premise or roleplay focus:\n${premise.trim()}` : '',
        toneAndBoundaries.trim()
            ? `Tone, rating, boundaries, and must-have behavior:\n${toneAndBoundaries.trim()}`
            : '',
        hasReferenceImage
            ? "Appearance reference: Use the attached image to inform the character's visible appearance. Do not invent image details you cannot confidently observe."
            : '',
        'Choose the amount of card detail that best serves the concept.',
        'Greeting requirements:',
        `Create exactly ${greetingCount} total greeting${greetingCount === 1 ? '' : 's'}, including first_mes. Put the primary opening in first_mes; ChatterUI will request the remaining ${Math.max(greetingCount - 1, 0)} alternate${greetingCount === 2 ? '' : 's'} separately after the core card.`,
        greetingCount > 1 ? greetingStyleDescription[greetingStyle] : '',
    ]
        .filter(Boolean)
        .join('\n\n')

export const formatDraftForReview = (draft: CharacterDraft): CharacterDraft =>
    normalizeCharacterDraft({
        ...draft,
        first_mes: convertToFormatInstruct(draft.first_mes),
    })

export const formatDraftUpdatesForReview = (
    updates: CharacterDraftUpdates
): CharacterDraftUpdates => {
    if (typeof updates.first_mes !== 'string') return updates
    return {
        ...updates,
        first_mes: convertToFormatInstruct(updates.first_mes),
    }
}
