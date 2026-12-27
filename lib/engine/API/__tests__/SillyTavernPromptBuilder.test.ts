import type { ContextBuilderParams } from '../ContextBuilder'

jest.mock('@lib/state/Chat', () => ({}))
jest.mock('@lib/state/Logger', () => ({
    Logger: {
        error: jest.fn(),
        errorToast: jest.fn(),
        info: jest.fn(),
        warn: jest.fn(),
        warnToast: jest.fn(),
    },
}))
jest.mock('@lib/state/Summaries', () => ({ recordContextUsage: jest.fn() }))
jest.mock('@lib/state/AuthorNotes', () => ({
    AuthorNotes: { db: { query: { activeForChat: jest.fn(async () => []) } } },
}))
jest.mock('@lib/state/Lorebooks', () => ({
    Lorebooks: {
        buildCharacterLorebookPrompt: jest.fn(async () => ({
            text: '',
            rawText: '',
            beforeText: '',
            afterText: '',
            length: 0,
            count: 0,
        })),
    },
}))
jest.mock('@lib/state/Macros', () => ({
    replaceMacros: (
        text: string,
        options?: { extraMacros?: { macro: string | RegExp; value: string }[] }
    ) =>
        (options?.extraMacros ?? []).reduce(
            (current, rule) => current.replaceAll(rule.macro, rule.value),
            text
        ),
}))
jest.mock('@lib/storage/MMKV', () => ({
    mmkv: {
        getBoolean: () => false,
    },
}))
jest.mock('@lib/utils/File', () => ({
    readBase64Async: jest.fn(),
}))

const { AuthorNotes } = require('@lib/state/AuthorNotes') as typeof import('@lib/state/AuthorNotes')
const { Lorebooks } = require('@lib/state/Lorebooks') as typeof import('@lib/state/Lorebooks')
const { readBase64Async } = require('@lib/utils/File') as typeof import('@lib/utils/File')
const { buildSillyTavernChatCompletionContext } =
    require('../SillyTavernPromptBuilder') as typeof import('../SillyTavernPromptBuilder')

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

const character = {
    id: 1,
    name: 'Character',
    description: 'CARD DESCRIPTION',
    personality: 'CARD PERSONALITY',
    scenario: 'CARD SCENARIO',
    mes_example: 'CARD EXAMPLES',
    system_prompt: '',
    system_prompt_override_enabled: false,
    post_history_instructions: '',
}

const user = {
    id: 2,
    name: 'User',
    description: 'ACTIVE PERSONA',
}

const messages = [
    {
        id: 1,
        name: 'User',
        is_user: true,
        swipe_id: 0,
        swipes: [
            {
                swipe: 'LATEST USER TURN',
                send_date: new Date('2026-07-12T12:00:00Z'),
            },
        ],
        attachments: [],
    },
]

const makeParams = ({
    prompts,
    order,
    settings = {},
}: {
    prompts: Record<string, unknown>[]
    order: { identifier: string; enabled: boolean }[]
    settings?: Record<string, unknown>
}): ContextBuilderParams =>
    ({
        apiConfig: apiConfig,
        apiValues: apiValues,
        messages: messages,
        character: character,
        user: user,
        instruct: {
            format_mode: 'sillytavern_openai',
            system_prompt: 'LEGACY MAIN',
            sillytavern_settings_json: JSON.stringify(settings),
            sillytavern_prompts_json: JSON.stringify(prompts),
            sillytavern_prompt_order_json: JSON.stringify([
                {
                    character_id: 100001,
                    order: order,
                },
            ]),
            sillytavern_active_order_id: '100001',
            timestamp: false,
            names: false,
            send_images: false,
            send_audio: false,
            last_image_only: true,
        },
        tokenizer: async (text: string) => text.length,
        chatTokenizer: async () => 'LATEST USER TURN'.length,
        maxLength: 48000,
        cache: {},
        includeLorebooks: true,
    }) as unknown as ContextBuilderParams

describe('SillyTavern prompt builder parity', () => {
    beforeEach(() => {
        jest.mocked(Lorebooks.buildCharacterLorebookPrompt).mockResolvedValue({
            text: '\n[Lorebook]\nLORE LINE\n[/Lorebook]\n',
            rawText: 'LORE LINE',
            beforeText: 'LORE LINE',
            afterText: '',
            length: 9,
            count: 1,
        })
    })

    test('keeps enabled markers even when custom prompts repeat their macros', async () => {
        const prompts = [
            {
                identifier: 'charPersonality',
                name: 'Personality',
                role: 'system',
                marker: true,
                injection_position: 0,
            },
            {
                identifier: 'worldInfoAfter',
                name: 'World Info After',
                role: 'system',
                marker: true,
                injection_position: 0,
            },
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
                identifier: 'worldInfoBefore',
                name: 'World Info Before',
                role: 'system',
                marker: true,
                injection_position: 0,
            },
            {
                identifier: 'personaDescription',
                name: 'Persona',
                role: 'system',
                marker: true,
                injection_position: 0,
            },
            {
                identifier: 'scenario',
                name: 'Scenario',
                role: 'system',
                marker: true,
                injection_position: 0,
            },
            {
                identifier: 'examples',
                name: 'Examples',
                role: 'assistant',
                content: 'EXAMPLES={{mesExamples}}',
                injection_position: 0,
            },
            {
                identifier: 'characterBook',
                name: 'Character Book',
                role: 'assistant',
                content: 'BOOK={{description}}|{{personality}}|{{scenario}}',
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
                identifier: 'prefill',
                name: 'Prefill',
                role: 'assistant',
                content: 'PRESET PREFILL',
                injection_position: 0,
            },
            {
                identifier: 'ufm',
                name: 'UFM',
                role: 'user',
                content: 'PRESET USER NOTE',
                injection_position: 0,
            },
            {
                identifier: 'chatHistory',
                name: 'History',
                role: 'system',
                marker: true,
                injection_position: 0,
            },
        ]
        const output = await buildSillyTavernChatCompletionContext(
            makeParams({
                prompts: prompts,
                order: prompts.map((prompt) => ({
                    identifier: prompt.identifier,
                    enabled: true,
                })),
                settings: {
                    custom_prompt_post_processing: 'merge_tools',
                    personality_format: "[{{char}}'s personality:\n{{personality}}]",
                    scenario_format: '[Circumstances:\n{{scenario}}]',
                    wi_format: '<worldinfo>\n{0}\n</worldinfo>\n',
                    squash_system_messages: false,
                },
            })
        )

        expect(output).toEqual([
            {
                role: 'system',
                content: "[Character's personality:\nCARD PERSONALITY]",
            },
            {
                role: 'assistant',
                content: 'PRESET MAIN\n\nPRESET THINKING',
            },
            {
                role: 'system',
                content:
                    '<worldinfo>\nLORE LINE\n</worldinfo>\n\n\nACTIVE PERSONA\n\n[Circumstances:\nCARD SCENARIO]',
            },
            {
                role: 'assistant',
                content:
                    'EXAMPLES=CARD EXAMPLES\n\nBOOK=CARD DESCRIPTION|CARD PERSONALITY|CARD SCENARIO\n\nPRESET JAILBREAK\n\nPRESET PREFILL',
            },
            {
                role: 'user',
                content: 'PRESET USER NOTE\n\nLATEST USER TURN',
            },
        ])
    })

    test('replaces main and jailbreak with character card overrides', async () => {
        jest.mocked(Lorebooks.buildCharacterLorebookPrompt).mockResolvedValue({
            text: '',
            rawText: '',
            beforeText: '',
            afterText: '',
            length: 0,
            count: 0,
        })
        const prompts = [
            {
                identifier: 'main',
                name: 'Main',
                role: 'assistant',
                content: 'PRESET MAIN FOR {{char}}',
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
                injection_position: 0,
            },
        ]
        const params = makeParams({
            prompts: prompts,
            order: prompts.map((prompt) => ({
                identifier: prompt.identifier,
                enabled: true,
            })),
            settings: {
                custom_prompt_post_processing: 'merge_tools',
            },
        })
        params.character = {
            ...character,
            system_prompt: 'CARD MAIN + {{original}}',
            system_prompt_override_enabled: true,
            post_history_instructions: 'CARD PHI + {{original}}',
        } as ContextBuilderParams['character']

        const output = await buildSillyTavernChatCompletionContext(params)

        expect(output).toEqual([
            {
                role: 'assistant',
                content: 'CARD MAIN + PRESET MAIN FOR Character\n\nCARD PHI + PRESET JAILBREAK',
            },
            {
                role: 'user',
                content: 'LATEST USER TURN',
            },
        ])
    })

    test('expands macros inside lorebook entry text', async () => {
        jest.mocked(Lorebooks.buildCharacterLorebookPrompt).mockResolvedValue({
            text: '',
            rawText: '{{char}} knows {{user}}',
            beforeText: '{{char}} knows {{user}}',
            afterText: '',
            length: 9,
            count: 1,
        })
        const prompts = [
            {
                identifier: 'worldInfoBefore',
                name: 'World Info Before',
                role: 'system',
                marker: true,
                injection_position: 0,
            },
            {
                identifier: 'chatHistory',
                name: 'History',
                role: 'system',
                marker: true,
                injection_position: 0,
            },
        ]
        const output = await buildSillyTavernChatCompletionContext(
            makeParams({
                prompts: prompts,
                order: prompts.map((prompt) => ({ identifier: prompt.identifier, enabled: true })),
            })
        )

        expect(output?.[0].content).toBe('Character knows User')
    })

    test('injects active author notes at their depth with macros expanded', async () => {
        jest.mocked(AuthorNotes.db.query.activeForChat).mockResolvedValueOnce([
            {
                id: 1,
                name: 'Note',
                content: 'NOTE FOR {{char}}',
                depth: 1,
                priority: 0,
                role: 'system',
                active: true,
                chat_id: 5,
                character_id: null,
            },
        ])
        const prompts = [
            {
                identifier: 'main',
                name: 'Main',
                role: 'system',
                content: 'MAIN',
                injection_position: 0,
            },
            {
                identifier: 'chatHistory',
                name: 'History',
                role: 'system',
                marker: true,
                injection_position: 0,
            },
        ]
        const output = await buildSillyTavernChatCompletionContext(
            makeParams({
                prompts: prompts,
                order: prompts.map((prompt) => ({ identifier: prompt.identifier, enabled: true })),
            })
        )

        expect(output?.map((message) => message.content)).toEqual([
            'MAIN',
            'NOTE FOR Character',
            'LATEST USER TURN',
        ])
    })

    test('places the summary via macro, or before history when the preset has no slot', async () => {
        const history = {
            identifier: 'chatHistory',
            name: 'History',
            role: 'system',
            marker: true,
            injection_position: 0,
        }
        const withMacro = [
            {
                identifier: 'main',
                name: 'Main',
                role: 'system',
                content: 'MAIN <recap>{{summary}}</recap>',
                injection_position: 0,
            },
            history,
        ]
        const build = (prompts: Record<string, unknown>[]) =>
            buildSillyTavernChatCompletionContext({
                ...makeParams({
                    prompts: prompts,
                    order: prompts.map((prompt) => ({
                        identifier: prompt.identifier as string,
                        enabled: true,
                    })),
                }),
                summaryText: 'EARLIER EVENTS',
            })

        expect((await build(withMacro))?.map((message) => message.content)).toEqual([
            'MAIN <recap>EARLIER EVENTS</recap>',
            'LATEST USER TURN',
        ])
        expect((await build([withMacro[0], history].slice(1)))?.map((m) => m.content)).toEqual([
            '[Summary of earlier conversation]\nEARLIER EVENTS',
            'LATEST USER TURN',
        ])
    })

    test('skips prompts whose injection trigger does not include normal generation', async () => {
        const prompts = [
            {
                identifier: 'main',
                name: 'Main',
                role: 'assistant',
                content: 'PRESET MAIN',
                injection_position: 0,
            },
            {
                identifier: 'quietOnly',
                name: 'Quiet Only',
                role: 'assistant',
                content: 'MUST NOT APPEAR',
                injection_position: 0,
                injection_trigger: ['quiet'],
            },
            {
                identifier: 'chatHistory',
                name: 'History',
                role: 'system',
                marker: true,
                injection_position: 0,
            },
        ]

        const output = await buildSillyTavernChatCompletionContext(
            makeParams({
                prompts: prompts,
                order: prompts.map((prompt) => ({
                    identifier: prompt.identifier,
                    enabled: true,
                })),
            })
        )

        expect(output).toEqual([
            {
                role: 'assistant',
                content: 'PRESET MAIN',
            },
            {
                role: 'user',
                content: 'LATEST USER TURN',
            },
        ])
    })

    test('keeps image attachments in generic chat completion history', async () => {
        jest.mocked(readBase64Async).mockResolvedValue('encoded-image')
        const params = makeParams({
            prompts: [
                {
                    identifier: 'chatHistory',
                    name: 'History',
                    role: 'system',
                    marker: true,
                    injection_position: 0,
                },
            ],
            order: [{ identifier: 'chatHistory', enabled: true }],
        })
        if (params.apiConfig.request.completionType.type !== 'chatCompletions') {
            throw new Error('Expected chat completions test configuration')
        }
        params.apiConfig = {
            ...params.apiConfig,
            request: {
                ...params.apiConfig.request,
                completionType: {
                    ...params.apiConfig.request.completionType,
                    supportsImages: true,
                },
            },
        }
        params.instruct = { ...params.instruct, send_images: true }
        params.messages = [
            {
                ...messages[0],
                attachments: [
                    {
                        id: 1,
                        chat_entry_id: 1,
                        uri: 'file:///image.png',
                        type: 'image',
                        mime_type: 'image/png',
                        name: 'image.png',
                        size: 10,
                    },
                ],
            },
        ] as ContextBuilderParams['messages']

        const output = await buildSillyTavernChatCompletionContext(params)

        expect(output).toEqual([
            {
                role: 'user',
                content: [
                    { type: 'text', text: 'LATEST USER TURN' },
                    {
                        type: 'image_url',
                        image_url: { url: 'data:image/png;base64,encoded-image' },
                    },
                ],
            },
        ])
    })

    test('places lore at the matching before and after markers', async () => {
        jest.mocked(Lorebooks.buildCharacterLorebookPrompt).mockResolvedValue({
            text: '\n[Lorebook]\nAFTER LORE\nBEFORE LORE\n[/Lorebook]\n',
            rawText: 'AFTER LORE\nBEFORE LORE',
            beforeText: 'BEFORE LORE',
            afterText: 'AFTER LORE',
            length: 21,
            count: 2,
        })
        const prompts = [
            {
                identifier: 'worldInfoAfter',
                name: 'World Info After',
                role: 'system',
                marker: true,
                injection_position: 0,
            },
            {
                identifier: 'main',
                name: 'Main',
                role: 'assistant',
                content: 'PRESET MAIN',
                injection_position: 0,
            },
            {
                identifier: 'worldInfoBefore',
                name: 'World Info Before',
                role: 'system',
                marker: true,
                injection_position: 0,
            },
            {
                identifier: 'chatHistory',
                name: 'History',
                role: 'system',
                marker: true,
                injection_position: 0,
            },
        ]

        const output = await buildSillyTavernChatCompletionContext(
            makeParams({
                prompts: prompts,
                order: prompts.map((prompt) => ({
                    identifier: prompt.identifier,
                    enabled: true,
                })),
                settings: {
                    wi_format: '<worldinfo>\n{0}\n</worldinfo>\n',
                },
            })
        )

        expect(output).toEqual([
            {
                role: 'system',
                content: '<worldinfo>\nAFTER LORE\n</worldinfo>\n',
            },
            {
                role: 'assistant',
                content: 'PRESET MAIN',
            },
            {
                role: 'system',
                content: '<worldinfo>\nBEFORE LORE\n</worldinfo>\n',
            },
            {
                role: 'user',
                content: 'LATEST USER TURN',
            },
        ])
    })

    test('sends the last user turn as final and adds the space replacement rule', async () => {
        const prompts = [
            { identifier: 'main', name: 'Main', role: 'system', content: 'PRESET MAIN' },
            { identifier: 'chatHistory', name: 'History', role: 'system', marker: true },
            { identifier: 'jailbreak', name: 'JB', role: 'system', content: 'PRESET JB' },
        ]

        const output = await buildSillyTavernChatCompletionContext(
            makeParams({
                prompts: prompts,
                order: prompts.map((prompt) => ({ identifier: prompt.identifier, enabled: true })),
                settings: {
                    assistant_prefill: 'PREFILL',
                    chatterui_final_message: 'last_user',
                    chatterui_space_replacement: 'braille',
                },
            })
        )

        expect(output?.map((message) => message.role)).toEqual(['system', 'system', 'user'])
        expect(output?.[0].content).toContain('PRESET MAIN\n\nResponse formatting requirement')
        expect(output?.[0].content).toContain('U+2800')
        expect(output?.[2].content).toBe('LATEST USER TURN')
    })
})
