import { postProcessSillyTavernMessages } from '../SillyTavernPromptPostProcessing'

const options = {
    assistantRole: 'assistant',
    charName: 'Character',
    contentName: 'content',
    systemRole: 'system',
    userName: 'User',
    userRole: 'user',
}

describe('SillyTavern prompt post-processing', () => {
    test('merge_tools squashes consecutive messages with matching roles', () => {
        const output = postProcessSillyTavernMessages(
            [
                { role: 'assistant', content: 'First assistant block' },
                { role: 'assistant', content: 'Second assistant block' },
                { role: 'system', content: 'System boundary' },
                { role: 'user', content: 'Preset user note' },
                { role: 'user', content: 'Actual request' },
            ],
            'merge_tools',
            options
        )

        expect(output).toEqual([
            {
                role: 'assistant',
                content: 'First assistant block\n\nSecond assistant block',
            },
            { role: 'system', content: 'System boundary' },
            {
                role: 'user',
                content: 'Preset user note\n\nActual request',
            },
        ])
    })

    test('preserves media while merging adjacent multimodal messages', () => {
        const output = postProcessSillyTavernMessages(
            [
                {
                    role: 'user',
                    content: [
                        { type: 'text', text: 'Look at this' },
                        { type: 'image_url', image_url: { url: 'data:image/png;base64,abc' } },
                    ],
                },
                { role: 'user', content: 'Now revise it' },
            ],
            'merge',
            options
        )

        expect(output).toEqual([
            {
                role: 'user',
                content: [
                    { type: 'text', text: 'Look at this' },
                    { type: 'image_url', image_url: { url: 'data:image/png;base64,abc' } },
                    { type: 'text', text: '\n\nNow revise it' },
                ],
            },
        ])
    })

    test('strict mode converts later system messages and inserts an initial user turn', () => {
        const output = postProcessSillyTavernMessages(
            [
                { role: 'system', content: 'Initial system prompt' },
                { role: 'assistant', content: 'Assistant setup' },
                { role: 'system', content: 'Later system block' },
                { role: 'user', content: 'Actual request' },
            ],
            'strict',
            options
        )

        expect(output).toEqual([
            { role: 'system', content: 'Initial system prompt' },
            { role: 'user', content: "Let's get started." },
            { role: 'assistant', content: 'Assistant setup' },
            { role: 'user', content: 'Later system block\n\nActual request' },
        ])
    })
})
