import type { CharacterCardData } from '@lib/state/Characters'
import type { ChatEntry } from '@lib/state/Chat'
import type { CharacterDraft } from '@lib/utils/CharacterDraft'

export const CHARACTER_TASK_AUTHOR_NAME = 'Assistant'

export const CHARACTER_TASK_AUTHOR_DESCRIPTION = ''

export const CHARACTER_TASK_AUTHOR_PERSONALITY = ''

export const CHARACTER_TASK_AUTHOR_SCENARIO = ''

export type CharacterTaskType = 'generate' | 'fork' | 'revise'

export type CharacterReferenceImage = {
    uri: string
    mimeType: string
    name: string
    size: number
}

const CHARACTER_TASK_SETUP = 'hey can u edit a character card for me'
const ROLEPLAY_CHAR_TOKEN = '__CHATTERUI_LITERAL_ROLEPLAY_CHAR__'
const ROLEPLAY_USER_TOKEN = '__CHATTERUI_LITERAL_ROLEPLAY_USER__'

export const protectRoleplayMacros = (text: string) =>
    text
        .replace(/\{\{char\}\}/gi, ROLEPLAY_CHAR_TOKEN)
        .replace(/\{\{user\}\}/gi, ROLEPLAY_USER_TOKEN)

export const restoreRoleplayMacros = (text: string) =>
    text.replaceAll(ROLEPLAY_CHAR_TOKEN, '{{char}}').replaceAll(ROLEPLAY_USER_TOKEN, '{{user}}')

export const createCharacterTaskAuthor = (
    base: NonNullable<CharacterCardData>
): NonNullable<CharacterCardData> => ({
    ...base,
    name: CHARACTER_TASK_AUTHOR_NAME,
    description: CHARACTER_TASK_AUTHOR_DESCRIPTION,
    personality: CHARACTER_TASK_AUTHOR_PERSONALITY,
    scenario: CHARACTER_TASK_AUTHOR_SCENARIO,
    first_mes: '',
    mes_example: '',
    creator_notes: '',
    system_prompt: '',
    system_prompt_override_enabled: false,
    post_history_instructions: '',
})

const createTaskMessage = ({
    id,
    name,
    isUser,
    order,
    text,
    referenceImage,
}: {
    id: number
    name: string
    isUser: boolean
    order: number
    text: string
    referenceImage?: CharacterReferenceImage
}): ChatEntry => {
    const now = new Date()
    return {
        id: id,
        chat_id: -1,
        name: name,
        is_user: isUser,
        order: order,
        swipe_id: 0,
        swipes: [
            {
                id: id,
                entry_id: id,
                swipe: text,
                send_date: now,
                gen_started: now,
                gen_finished: now,
                timings: null,
            },
        ],
        attachments: referenceImage
            ? [
                  {
                      id: -1,
                      chat_entry_id: id,
                      uri: referenceImage.uri,
                      type: 'image',
                      mime_type: referenceImage.mimeType,
                      name: referenceImage.name,
                      size: referenceImage.size,
                  },
              ]
            : [],
    }
}

const appendTaskMessage = ({
    messages,
    name,
    isUser,
    text,
    referenceImage,
}: {
    messages: ChatEntry[]
    name: string
    isUser: boolean
    text: string
    referenceImage?: CharacterReferenceImage
}) => [
    ...messages,
    createTaskMessage({
        id: -(messages.length + 1),
        name: name,
        isUser: isUser,
        order: messages.length,
        text: text.trim(),
        referenceImage: referenceImage,
    }),
]

export const createCharacterTaskMessages = ({
    userName,
    task,
    previousMessages,
    referenceImage,
}: {
    userName: string
    task: string
    taskType: CharacterTaskType
    previousMessages?: ChatEntry[]
    referenceImage?: CharacterReferenceImage
}): ChatEntry[] => {
    if (previousMessages?.length) {
        return appendTaskMessage({
            messages: previousMessages,
            name: userName,
            isUser: true,
            text: task,
            referenceImage: referenceImage,
        })
    }

    return [
        createTaskMessage({
            id: -1,
            name: userName,
            isUser: true,
            order: 0,
            text: task.trim(),
            referenceImage: referenceImage,
        }),
    ]
}

export const createCharacterTaskSetupMessages = ({
    userName,
}: {
    userName: string
}): ChatEntry[] => [
    createTaskMessage({
        id: -1,
        name: userName,
        isUser: true,
        order: 0,
        text: CHARACTER_TASK_SETUP,
    }),
]

export const serializeCharacterTaskCard = ({
    card,
    draft,
    alternateGreetings,
}: {
    card?: NonNullable<CharacterCardData>
    draft: CharacterDraft
    // Live greeting texts; indices match greeting_ops. Omit for none.
    alternateGreetings?: string[]
}) =>
    JSON.stringify(
        {
            spec: 'chara_card_v2',
            spec_version: '2.0',
            data: {
                name: draft.name,
                description: draft.description,
                personality: draft.personality,
                scenario: draft.scenario,
                first_mes: draft.first_mes,
                mes_example: draft.mes_example,
                creator_notes: draft.creator_notes,
                system_prompt: draft.system_prompt,
                post_history_instructions: draft.post_history_instructions,
                alternate_greetings: alternateGreetings ?? [],
                tags: draft.tags,
                creator: card?.creator ?? '',
                character_version: card?.character_version ?? '',
            },
        },
        null,
        4
    )

export const appendCharacterTaskResponse = ({
    messages,
    response,
}: {
    messages: ChatEntry[]
    response: string
}) =>
    appendTaskMessage({
        messages: messages,
        name: CHARACTER_TASK_AUTHOR_NAME,
        isUser: false,
        text: response,
    })
