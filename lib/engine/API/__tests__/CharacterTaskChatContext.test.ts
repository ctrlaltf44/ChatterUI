import {
    appendCharacterTaskResponse,
    CHARACTER_TASK_AUTHOR_NAME,
    createCharacterTaskAuthor,
    createCharacterTaskMessages,
    createCharacterTaskSetupMessages,
    serializeCharacterTaskCard,
} from '../../CharacterTaskChat'
import type { ContextBuilderParams } from '../ContextBuilder'

jest.mock('@lib/markdown/ThinkTags', () => ({
    buildThinkRules: () => [],
}))
jest.mock('@lib/state/Characters', () => ({}))
jest.mock('@lib/state/Chat', () => ({}))
jest.mock('@lib/state/Instructs', () => ({
    defaultSystemPromptFormat: '{{system_prompt}}',
}))
jest.mock('@lib/state/Logger', () => ({
    Logger: {
        error: jest.fn(),
        errorToast: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        warnToast: jest.fn(),
    },
}))
jest.mock('@lib/state/Summaries', () => ({
    recordContextUsage: jest.fn(),
    applySummaries: (messages: unknown[]) => ({ messages: messages, summaryText: '', count: 0 }),
    Summaries: {
        db: {
            query: {
                chatFlags: jest.fn(async () => ({ use_summaries: false })),
                list: jest.fn(async () => []),
            },
        },
    },
}))
jest.mock('@lib/state/AuthorNotes', () => ({
    AuthorNotes: { db: { query: { activeForChat: jest.fn(async () => []) } } },
}))
jest.mock('@lib/state/Lorebooks', () => ({
    Lorebooks: {
        buildCharacterLorebookPrompt: jest.fn(async () => ({
            text: '',
            length: 0,
            count: 0,
        })),
    },
}))
jest.mock('@lib/state/Macros', () => ({
    replaceMacros: (
        text: string,
        options?: { extraMacros?: { macro: string | RegExp; value: string }[] }
    ) => {
        const expanded = (options?.extraMacros ?? []).reduce(
            (current, rule) => current.replaceAll(rule.macro, rule.value),
            text
        )
        return expanded
            .replaceAll('{{char}}', 'ACTIVE CHARACTER')
            .replaceAll('{{user}}', 'ACTIVE USER')
    },
}))
jest.mock('@lib/storage/MMKV', () => ({
    mmkv: {
        getBoolean: () => false,
    },
}))
jest.mock('@lib/utils/File', () => ({
    readBase64Async: jest.fn(),
}))

const { buildChatCompletionContext } =
    require('../ContextBuilder') as typeof import('../ContextBuilder')

declare const describe: any
declare const expect: any
declare const jest: any
declare const test: any

const apiConfig = {
    features: {
        useFirstMessage: false,
    },
    payload: {
        type: 'openai',
    },
    request: {
        completionType: {
            type: 'chatCompletions',
            userRole: 'user',
            systemRole: 'system',
            assistantRole: 'assistant',
            contentName: 'content',
        },
    },
}

const apiValues = {
    prefill: '',
    firstMessage: '',
}

const character = createCharacterTaskAuthor({
    id: 1,
    type: 'character',
    name: '',
    profile_name: '',
    description: '',
    personality: '',
    scenario: '',
    first_mes: '',
    mes_example: '',
    creator_notes: '',
    system_prompt: '',
    system_prompt_override_enabled: false,
    post_history_instructions: '',
    image_id: -1,
    creator: '',
    character_version: '',
    favorite: false,
    last_modified: 0,
    background_image: null,
    tags: [],
    alternate_greetings: [],
})

const user = {
    id: 2,
    name: 'User Name',
    description: '',
}

const messages = createCharacterTaskMessages({
    userName: user.name,
    task: 'CARD TASK AS USER MESSAGE',
    taskType: 'generate',
})

const expectedGenerationChat = messages.map((message) => ({
    role: message.is_user ? 'user' : 'assistant',
    content: message.swipes[message.swipe_id].swipe,
}))

const cache = {
    userCache: {
        otherName: '',
        description_length: 0,
        examples_length: 0,
        personality_length: 0,
        scenario_length: 0,
        system_prompt_length: 0,
    },
    characterCache: {
        otherName: '',
        description_length: 0,
        examples_length: 0,
        personality_length: 0,
        scenario_length: 0,
        system_prompt_length: 0,
    },
    instructCache: {
        charName: '',
        userName: '',
        system_prompt_length: 0,
        system_prefix_length: 0,
        system_suffix_length: 0,
        input_prefix_length: 0,
        input_suffix_length: 0,
        output_prefix_length: 0,
        last_output_prefix_length: 0,
        output_suffix_length: 0,
        user_alignment_message_length: 0,
    },
}

const baseInstruct = {
    system_prompt: 'PRESET MAIN\nPRESET JAILBREAK',
    system_prompt_format: '{{system_prompt}}\n{{character_desc}}\n{{user_desc}}',
    system_prefix: '',
    system_suffix: '',
    input_prefix: '',
    input_suffix: '',
    output_prefix: '',
    last_output_prefix: '',
    output_suffix: '',
    timestamp: false,
    names: false,
    examples: false,
    personality: true,
    scenario: true,
    send_images: false,
    send_audio: false,
    last_image_only: true,
}

const makeParams = (instruct: Record<string, unknown>): ContextBuilderParams =>
    ({
        apiConfig: apiConfig,
        apiValues: apiValues,
        messages: messages,
        character: character,
        user: user,
        instruct: instruct,
        tokenizer: async (text: string) => text.length,
        chatTokenizer: async (entry: (typeof messages)[number]) => entry.swipes[0].swipe.length,
        maxLength: 100000,
        cache: cache,
        includeLorebooks: false,
    }) as unknown as ContextBuilderParams

describe('character task chat context', () => {
    test('preserves literal roleplay macros in standalone task messages', async () => {
        const taskMessages = createCharacterTaskMessages({
            userName: user.name,
            task: 'Use {{char}} for the character and {{user}} for the user.',
            taskType: 'generate',
        })
        const params = makeParams({
            ...baseInstruct,
            format_mode: 'legacy',
        })
        params.messages = taskMessages
        params.standaloneTask = {
            systemPrompt: 'Complete the card task.',
            preserveRoleplayMacros: true,
        }

        const output = await buildChatCompletionContext(params)

        expect(output).toContainEqual({
            role: 'user',
            content: 'Use {{char}} for the character and {{user}} for the user.',
        })
    })

    test('uses the normal legacy chat shape with the task as a user message', async () => {
        const output = await buildChatCompletionContext(
            makeParams({
                ...baseInstruct,
                format_mode: 'legacy',
            })
        )

        expect(output).toEqual([
            {
                role: 'system',
                content: 'PRESET MAIN\nPRESET JAILBREAK\n\n',
            },
            ...expectedGenerationChat,
        ])
    })

    test('places the task at chatHistory and keeps normal preset prefill behavior', async () => {
        const prompts = [
            {
                identifier: 'main',
                name: 'Main',
                role: 'assistant',
                content: 'PRESET MAIN FOR {{char}} WITH {{user}}',
                injection_position: 0,
            },
            {
                identifier: 'charPersonality',
                name: 'Personality',
                role: 'system',
                marker: true,
                content: '',
                injection_position: 0,
            },
            {
                identifier: 'personaDescription',
                name: 'Persona',
                role: 'system',
                marker: true,
                content: '',
                injection_position: 0,
            },
            {
                identifier: 'jailbreak',
                name: 'Jailbreak',
                role: 'assistant',
                content: 'PRESET JAILBREAK',
                injection_position: 0,
            },
            {
                identifier: 'chatHistory',
                name: 'History',
                role: 'system',
                marker: true,
                content: '',
                injection_position: 0,
            },
        ]
        const promptOrder = [
            {
                character_id: 100001,
                order: prompts.map((prompt) => ({
                    identifier: prompt.identifier,
                    enabled: true,
                })),
            },
        ]
        const output = await buildChatCompletionContext(
            makeParams({
                ...baseInstruct,
                format_mode: 'sillytavern_openai',
                sillytavern_settings_json: JSON.stringify({
                    assistant_prefill: 'PRESET PREFILL',
                    squash_system_messages: false,
                }),
                sillytavern_prompts_json: JSON.stringify(prompts),
                sillytavern_prompt_order_json: JSON.stringify(promptOrder),
                sillytavern_active_order_id: '100001',
            })
        )

        expect(output).toEqual([
            {
                role: 'assistant',
                content: 'PRESET MAIN FOR Assistant WITH User Name',
            },
            {
                role: 'assistant',
                content: 'PRESET JAILBREAK',
            },
            ...expectedGenerationChat,
            {
                role: 'assistant',
                content: 'PRESET PREFILL',
            },
        ])
    })

    test('applies merge_tools to the preset note and direct card request', async () => {
        const prompts = [
            {
                identifier: 'main',
                name: 'Main',
                role: 'assistant',
                content: 'PRESET MAIN',
                injection_position: 0,
            },
            {
                identifier: 'userNote',
                name: 'User Note',
                role: 'user',
                content: 'PRESET USER NOTE',
                injection_position: 0,
            },
            {
                identifier: 'chatHistory',
                name: 'History',
                role: 'system',
                marker: true,
                content: '',
                injection_position: 0,
            },
        ]
        const promptOrder = [
            {
                character_id: 100001,
                order: prompts.map((prompt) => ({
                    identifier: prompt.identifier,
                    enabled: true,
                })),
            },
        ]
        const output = await buildChatCompletionContext(
            makeParams({
                ...baseInstruct,
                format_mode: 'sillytavern_openai',
                sillytavern_settings_json: JSON.stringify({
                    custom_prompt_post_processing: 'merge_tools',
                    squash_system_messages: false,
                }),
                sillytavern_prompts_json: JSON.stringify(prompts),
                sillytavern_prompt_order_json: JSON.stringify(promptOrder),
                sillytavern_active_order_id: '100001',
            })
        )

        expect(output).toEqual([
            {
                role: 'assistant',
                content: 'PRESET MAIN',
            },
            {
                role: 'user',
                content: 'PRESET USER NOTE\n\nCARD TASK AS USER MESSAGE',
            },
        ])
    })

    test('keeps SillyTavern persona and user-note roles around the task chat', async () => {
        const prompts = [
            {
                identifier: 'main',
                name: 'Main',
                role: 'assistant',
                content: 'PRESET MAIN',
                injection_position: 0,
            },
            {
                identifier: 'thinking',
                name: 'Thinking',
                role: 'assistant',
                content: 'PRESET THINKING',
                injection_position: 0,
            },
            {
                identifier: 'personaDescription',
                name: 'Persona',
                role: 'system',
                marker: true,
                content: '',
                injection_position: 0,
            },
            {
                identifier: 'prefill',
                name: 'Prefill',
                role: 'assistant',
                content: 'PRESET PREFILL',
                injection_position: 0,
            },
            {
                identifier: 'userNote',
                name: 'User Note',
                role: 'user',
                content: 'PRESET USER NOTE',
                injection_position: 0,
            },
            {
                identifier: 'chatHistory',
                name: 'History',
                role: 'system',
                marker: true,
                content: '',
                injection_position: 0,
            },
        ]
        const promptOrder = [
            {
                character_id: 100001,
                order: prompts.map((prompt) => ({
                    identifier: prompt.identifier,
                    enabled: true,
                })),
            },
        ]
        const params = makeParams({
            ...baseInstruct,
            format_mode: 'sillytavern_openai',
            sillytavern_settings_json: JSON.stringify({
                custom_prompt_post_processing: 'merge_tools',
                squash_system_messages: false,
            }),
            sillytavern_prompts_json: JSON.stringify(prompts),
            sillytavern_prompt_order_json: JSON.stringify(promptOrder),
            sillytavern_active_order_id: '100001',
        })
        params.user = {
            ...user,
            description: 'ACTIVE PERSONA',
        } as ContextBuilderParams['user']

        const output = await buildChatCompletionContext(params)

        expect(output).toEqual([
            {
                role: 'assistant',
                content: 'PRESET MAIN\n\nPRESET THINKING',
            },
            {
                role: 'system',
                content: 'ACTIVE PERSONA',
            },
            {
                role: 'assistant',
                content: 'PRESET PREFILL',
            },
            {
                role: 'user',
                content: 'PRESET USER NOTE\n\nCARD TASK AS USER MESSAGE',
            },
        ])
    })

    test('uses the dedicated author character without overriding the active preset', () => {
        expect(character.name).toBe(CHARACTER_TASK_AUTHOR_NAME)
        expect(character.name).toBe('Assistant')
        expect(character.system_prompt_override_enabled).toBe(false)
        expect(character.description).toBe('')
        expect(character.personality).toBe('')
        expect(character.scenario).toBe('')
        expect(character.first_mes).toBe('')
        expect(character.mes_example).toBe('')
    })

    test('sends generation as one ordinary user message', () => {
        const text = messages.map((message) => message.swipes[message.swipe_id].swipe)

        expect(messages.map((message) => message.is_user)).toEqual([true])
        expect(text).toEqual(['CARD TASK AS USER MESSAGE'])
    })

    test('starts revision with one ordinary setup message and no synthetic handoff', () => {
        const revisionMessages = createCharacterTaskSetupMessages({
            userName: user.name,
        })
        const text = revisionMessages.map((message) => message.swipes[message.swipe_id].swipe)

        expect(revisionMessages.map((message) => message.is_user)).toEqual([true])
        expect(text[0]).toBe('hey can u edit a character card for me')
    })

    test('uses the same setup for a fork', () => {
        const forkMessages = createCharacterTaskSetupMessages({
            userName: user.name,
        })
        const text = forkMessages.map((message) => message.swipes[message.swipe_id].swipe)

        expect(forkMessages.map((message) => message.is_user)).toEqual([true])
        expect(text[0]).toBe('hey can u edit a character card for me')
    })

    test('attaches an optional appearance reference to the generation request', () => {
        const messages = createCharacterTaskMessages({
            userName: user.name,
            task: 'Build a character from this appearance reference.',
            taskType: 'generate',
            referenceImage: {
                uri: 'file:///cache/reference.png',
                mimeType: 'image/png',
                name: 'reference.png',
                size: 1234,
            },
        })

        expect(messages).toHaveLength(1)
        expect(messages[0].attachments).toEqual([
            {
                id: -1,
                chat_entry_id: -1,
                uri: 'file:///cache/reference.png',
                type: 'image',
                mime_type: 'image/png',
                name: 'reference.png',
                size: 1234,
            },
        ])
    })

    test('retains the generated assistant handoff before attaching the card request', () => {
        const setupMessages = createCharacterTaskSetupMessages({
            userName: user.name,
        })
        const handoffMessages = appendCharacterTaskResponse({
            messages: setupMessages,
            response: 'Paste the card and tell me what to change.',
        })
        const requestMessages = createCharacterTaskMessages({
            userName: user.name,
            task: 'FULL V2 CARD AND FIRST CHANGE',
            taskType: 'revise',
            previousMessages: handoffMessages,
        })
        const text = requestMessages.map((message) => message.swipes[message.swipe_id].swipe)

        expect(requestMessages.map((message) => message.is_user)).toEqual([true, false, true])
        expect(text).toEqual([
            'hey can u edit a character card for me',
            'Paste the card and tell me what to change.',
            'FULL V2 CARD AND FIRST CHANGE',
        ])
    })

    test('serializes the complete source card as Character Card V2 JSON', () => {
        const serialized = serializeCharacterTaskCard({
            alternateGreetings: ['Alternate hello'],
            card: {
                ...character,
                creator: 'Card Author',
                character_version: '3.1',
                alternate_greetings: [{ id: 4, character_id: 1, greeting: 'Alternate hello' }],
            },
            draft: {
                name: 'Amber',
                description: 'Description',
                personality: 'Personality',
                scenario: 'Scenario',
                first_mes: 'Hello',
                mes_example: 'Example',
                creator_notes: 'Notes',
                system_prompt: 'System',
                post_history_instructions: 'Post history',
                tags: ['adult', 'bookstore'],
            },
        })

        expect(JSON.parse(serialized)).toEqual({
            spec: 'chara_card_v2',
            spec_version: '2.0',
            data: {
                name: 'Amber',
                description: 'Description',
                personality: 'Personality',
                scenario: 'Scenario',
                first_mes: 'Hello',
                mes_example: 'Example',
                creator_notes: 'Notes',
                system_prompt: 'System',
                post_history_instructions: 'Post history',
                alternate_greetings: ['Alternate hello'],
                tags: ['adult', 'bookstore'],
                creator: 'Card Author',
                character_version: '3.1',
            },
        })
    })

    test('can omit alternate greetings from the core card task', () => {
        const serialized = serializeCharacterTaskCard({
            card: {
                ...character,
                alternate_greetings: [
                    { id: 4, character_id: 1, greeting: 'A very long alternate opening' },
                ],
            },
            draft: {
                name: 'Amber',
                description: 'Description',
                personality: 'Personality',
                scenario: 'Scenario',
                first_mes: 'Hello',
                mes_example: 'Example',
                creator_notes: 'Notes',
                system_prompt: 'System',
                post_history_instructions: 'Post history',
                tags: [],
            },
        })

        expect(JSON.parse(serialized).data.alternate_greetings).toEqual([])
    })

    test('continues a completed card task by appending only the next direction', () => {
        const completedMessages = appendCharacterTaskResponse({
            messages: createCharacterTaskMessages({
                userName: user.name,
                task: 'FULL V2 CARD AND FIRST CHANGE',
                taskType: 'revise',
                previousMessages: appendCharacterTaskResponse({
                    messages: createCharacterTaskSetupMessages({ userName: user.name }),
                    response: 'Send it over.',
                }),
            }),
            response: '{"spec":"chara_card_v2","spec_version":"2.0","data":{"name":"Amber"}}',
        })
        const followupMessages = createCharacterTaskMessages({
            userName: user.name,
            task: 'FIX THE GREETING',
            taskType: 'revise',
            previousMessages: completedMessages,
        })
        const text = followupMessages.map((message) => message.swipes[message.swipe_id].swipe)

        expect(text.slice(-2)).toEqual([
            '{"spec":"chara_card_v2","spec_version":"2.0","data":{"name":"Amber"}}',
            'FIX THE GREETING',
        ])
    })
})

describe('insertAtDepth', () => {
    test('places notes by distance from the end and clamps past the start', () => {
        const { insertAtDepth } = require('../InsertAtDepth') as typeof import('../InsertAtDepth')
        expect(
            insertAtDepth(
                ['a', 'b', 'c'],
                [
                    { depth: 0, item: 'end' },
                    { depth: 2, item: 'mid' },
                    { depth: 9, item: 'top' },
                ]
            )
        ).toEqual(['top', 'a', 'mid', 'b', 'c', 'end'])
    })
})
