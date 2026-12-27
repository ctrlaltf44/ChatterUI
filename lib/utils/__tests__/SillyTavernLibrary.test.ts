import { parseSillyTavernChat, parseSillyTavernSettings } from '../SillyTavernLibrary'

describe('parseSillyTavernSettings', () => {
    test('maps tag ids to character filenames without importing other settings', () => {
        const result = parseSillyTavernSettings(
            JSON.stringify({
                tags: [
                    { id: 'a', name: 'Favorite cast' },
                    { id: 'b', name: 'Fantasy' },
                ],
                tag_map: {
                    'Card.png': ['a', 'b', 'missing'],
                },
                api_key: 'ignored',
            })
        )

        expect(result.tagsByFilename.get('Card.png')).toEqual(['Favorite cast', 'Fantasy'])
    })
})

describe('parseSillyTavernChat', () => {
    test('preserves messages, selected swipe, alternate swipes, and timestamps', () => {
        const chat = parseSillyTavernChat(
            [
                JSON.stringify({
                    user_name: 'User',
                    character_name: 'Card',
                    create_date: '2026-01-01T00:00:00.000Z',
                    chat_metadata: { note: 'kept in parsed metadata' },
                }),
                JSON.stringify({
                    name: 'Card',
                    is_user: false,
                    is_system: false,
                    send_date: '2026-01-01T00:01:00.000Z',
                    mes: 'second',
                    swipe_id: 1,
                    swipes: ['first', 'second'],
                    swipe_info: [{ extra: { model: 'a' } }, { extra: { model: 'b' } }],
                }),
            ].join('\n'),
            new Date('2025-01-01T00:00:00.000Z')
        )

        expect(chat.createDate.toISOString()).toBe('2026-01-01T00:00:00.000Z')
        expect(chat.messages).toHaveLength(1)
        expect(chat.messages[0].swipes).toEqual(['first', 'second'])
        expect(chat.messages[0].swipeId).toBe(1)
        expect(chat.lastModified).toBe(new Date('2026-01-01T00:01:00.000Z').getTime())
    })
})
