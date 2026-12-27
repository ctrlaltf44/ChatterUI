import { useState } from 'react'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { SafeAreaView } from 'react-native-safe-area-context'

import ThemedButton from '@components/buttons/ThemedButton'
import HorizontalSelector from '@components/input/HorizontalSelector'
import ThemedSlider from '@components/input/ThemedSlider'
import ThemedSwitch from '@components/input/ThemedSwitch'
import ThemedTextInput from '@components/input/ThemedTextInput'
import Alert from '@components/views/Alert'
import HeaderTitle from '@components/views/HeaderTitle'
import { useAsyncLiveQuery } from '@lib/hooks/AsyncLiveQuery'
import { AuthorNote, AuthorNotes, AuthorNoteScope, getNoteScope } from '@lib/state/AuthorNotes'
import { Characters } from '@lib/state/Characters'
import { Chats } from '@lib/state/Chat'
import { Theme } from '@lib/theme/ThemeManager'

const noNotes: AuthorNote[] = []
const scopeLabel: Record<AuthorNoteScope, string> = {
    chat: 'This chat',
    character: 'This character',
    global: 'Global',
}

const scopeIds = (scope: AuthorNoteScope, characterId?: number, chatId?: number) => ({
    chat_id: scope === 'chat' ? (chatId ?? null) : null,
    character_id: scope === 'character' ? (characterId ?? null) : null,
})

const NoteEditor = ({
    note,
    characterId,
    chatId,
    onDone,
}: {
    note: AuthorNote
    characterId?: number
    chatId?: number
    onDone: () => void
}) => {
    const { spacing } = Theme.useTheme()
    const [draft, setDraft] = useState(note)
    const [scope, setScope] = useState<AuthorNoteScope>(getNoteScope(note))

    const save = async () => {
        const { id, ...rest } = draft
        await AuthorNotes.db.mutate.update(id, { ...rest, ...scopeIds(scope, characterId, chatId) })
        onDone()
    }

    return (
        <KeyboardAwareScrollView
            style={{ paddingHorizontal: spacing.xl2 }}
            contentContainerStyle={{ rowGap: spacing.m, paddingBottom: spacing.xl3 }}>
            <ThemedTextInput
                label="Name"
                value={draft.name}
                onChangeText={(name) => setDraft({ ...draft, name })}
            />
            <ThemedTextInput
                label="Note"
                description="Injected into the prompt. Macros like {{char}} and {{user}} work."
                value={draft.content}
                onChangeText={(content) => setDraft({ ...draft, content })}
                multiline
                numberOfLines={8}
            />
            <HorizontalSelector
                label="Applies To"
                values={(['chat', 'character', 'global'] as const).map((value) => ({
                    label: scopeLabel[value],
                    value: value,
                }))}
                selected={scope}
                onPress={setScope}
            />
            <HorizontalSelector
                label="Role"
                values={(['system', 'user', 'assistant'] as const).map((value) => ({
                    label: value[0].toUpperCase() + value.slice(1),
                    value: value,
                }))}
                selected={draft.role}
                onPress={(role) => setDraft({ ...draft, role })}
            />
            <ThemedSlider
                label="Depth (messages from the end)"
                value={draft.depth}
                onValueChange={(depth) => setDraft({ ...draft, depth })}
                min={0}
                max={20}
                step={1}
            />
            <ThemedSlider
                label="Priority (higher goes first at the same depth)"
                value={draft.priority}
                onValueChange={(priority) => setDraft({ ...draft, priority })}
                min={-10}
                max={10}
                step={1}
            />
            <ThemedSwitch
                label="Active"
                value={draft.active}
                onChangeValue={(active) => setDraft({ ...draft, active })}
            />
            <View style={{ flexDirection: 'row', columnGap: spacing.m }}>
                <ThemedButton label="Cancel" variant="secondary" onPress={onDone} />
                <ThemedButton label="Save" onPress={save} />
            </View>
        </KeyboardAwareScrollView>
    )
}

const NoteItem = ({ note, onPress }: { note: AuthorNote; onPress: () => void }) => {
    const styles = useStyles()
    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Edit ${note.name}`}
            style={styles.item}
            onPress={onPress}>
            <View style={styles.itemHeader}>
                <Text numberOfLines={1} style={styles.title}>
                    {note.name}
                </Text>
                <Text style={note.active ? styles.on : styles.off}>
                    {note.active ? 'ON' : 'OFF'}
                </Text>
            </View>
            <Text style={styles.meta}>
                {scopeLabel[getNoteScope(note)]} / depth {note.depth} / {note.role}
            </Text>
            {!!note.content.trim() && (
                <Text numberOfLines={3} style={styles.content}>
                    {note.content}
                </Text>
            )}
        </Pressable>
    )
}

const AuthorNotesScreen = () => {
    const { spacing } = Theme.useTheme()
    const styles = useStyles()
    const chatId = Chats.useChatState((state) => state.data?.id)
    const characterId = Characters.useCharacterStore((state) => state.id)
    const [editing, setEditing] = useState<AuthorNote>()
    const { data: notes } = useAsyncLiveQuery(
        `author-notes:${characterId ?? -1}:${chatId ?? -1}`,
        () => AuthorNotes.db.query.forChat(characterId, chatId),
        ['author_notes'],
        noNotes
    )

    const addNote = async () => {
        const id = await AuthorNotes.db.mutate.create({
            name: 'New Note',
            ...scopeIds(chatId ? 'chat' : 'global', characterId, chatId),
        })
        const created = (await AuthorNotes.db.query.forChat(characterId, chatId)).find(
            (note) => note.id === id
        )
        if (created) setEditing(created)
    }

    const confirmDelete = (note: AuthorNote) =>
        Alert.alert({
            title: 'Delete Note',
            description: `Delete '${note.name}'? This cannot be undone.`,
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Delete Note',
                    type: 'warning',
                    onPress: async () => {
                        await AuthorNotes.db.mutate.remove(note.id)
                        setEditing(undefined)
                    },
                },
            ],
        })

    return (
        <SafeAreaView edges={['bottom']} style={{ flex: 1, paddingTop: spacing.xl }}>
            <HeaderTitle title={editing ? editing.name : 'Author Notes'} />
            {editing ? (
                <>
                    <NoteEditor
                        key={editing.id}
                        note={editing}
                        characterId={characterId}
                        chatId={chatId}
                        onDone={() => setEditing(undefined)}
                    />
                    <View style={{ padding: spacing.xl2 }}>
                        <ThemedButton
                            label="Delete Note"
                            variant="critical"
                            onPress={() => confirmDelete(editing)}
                        />
                    </View>
                </>
            ) : (
                <>
                    <FlatList
                        style={{ paddingHorizontal: spacing.xl }}
                        contentContainerStyle={{ rowGap: spacing.m, paddingBottom: spacing.xl2 }}
                        data={notes}
                        keyExtractor={(note) => note.id.toString()}
                        renderItem={({ item }) => (
                            <NoteItem note={item} onPress={() => setEditing(item)} />
                        )}
                        ListEmptyComponent={
                            <Text style={styles.empty}>
                                No notes yet. Notes are injected into the prompt at a set depth.
                            </Text>
                        }
                    />
                    <View style={{ padding: spacing.xl }}>
                        <ThemedButton label="Add Note" iconName="plus" onPress={addNote} />
                    </View>
                </>
            )}
        </SafeAreaView>
    )
}

export default AuthorNotesScreen

const useStyles = () => {
    const { color, spacing, fontSize } = Theme.useTheme()
    return StyleSheet.create({
        item: {
            padding: spacing.l,
            borderRadius: spacing.m,
            backgroundColor: color.neutral._200,
            rowGap: spacing.s,
        },
        itemHeader: { flexDirection: 'row', justifyContent: 'space-between', columnGap: spacing.m },
        title: { color: color.text._100, fontSize: fontSize.l, flex: 1 },
        meta: { color: color.text._400, fontSize: fontSize.s },
        content: { color: color.text._300 },
        on: { color: color.primary._500, fontWeight: 'bold' },
        off: { color: color.text._500, fontWeight: 'bold' },
        empty: {
            color: color.text._400,
            fontStyle: 'italic',
            textAlign: 'center',
            padding: spacing.xl2,
        },
    })
}
