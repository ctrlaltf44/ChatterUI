import { AntDesign } from '@expo/vector-icons'
import { usePreventRemove } from '@react-navigation/core'
import { count, eq } from 'drizzle-orm'
import * as DocumentPicker from 'expo-document-picker'
import { ImageBackground } from 'expo-image'
import { Redirect, useNavigation, useRouter } from 'expo-router'
import { useEffect, useState } from 'react'
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useShallow } from 'zustand/react/shallow'

import ThemedButton from '@components/buttons/ThemedButton'
import DropdownSheet from '@components/input/DropdownSheet'
import StringArrayEditor from '@components/input/StringArrayEditor'
import ThemedSwitch from '@components/input/ThemedSwitch'
import ThemedTextInput from '@components/input/ThemedTextInput'
import Alert from '@components/views/Alert'
import Avatar from '@components/views/Avatar'
import AvatarViewer from '@components/views/AvatarViewer'
import ContextMenu from '@components/views/ContextMenu'
import HeaderTitle from '@components/views/HeaderTitle'
import { readDb } from '@db'
import { useAsyncLiveQuery } from '@lib/hooks/AsyncLiveQuery'
import { useDebounceTokenizer } from '@lib/hooks/Tokenizer'
import { CharacterCardData, Characters } from '@lib/state/Characters'
import { Chats } from '@lib/state/Chat'
import { useAvatarViewerStore } from '@lib/state/components/AvatarViewer'
import { Logger } from '@lib/state/Logger'
import { Lorebooks } from '@lib/state/Lorebooks'
import { Theme } from '@lib/theme/ThemeManager'
import { characterTags, tags } from 'db/schema'

type LorebookListItem = Awaited<ReturnType<typeof Lorebooks.db.query.summaryList>>[number]
const noLorebooks: LorebookListItem[] = []
const noTags: { tag: string; id: number; tagCount: number }[] = []

const ChracterEditorScreen = () => {
    const styles = useStyles()
    const { color, spacing } = Theme.useTheme()
    const navigation = useNavigation()
    const router = useRouter()
    const data = useAsyncLiveQuery(
        'character-editor:tags',
        () =>
            readDb
                .select({
                    tag: tags.tag,
                    id: tags.id,
                    tagCount: count(characterTags.tag_id),
                })
                .from(tags)
                .leftJoin(characterTags, eq(characterTags.tag_id, tags.id))
                .groupBy(tags.id),
        ['tags', 'character_tags'],
        noTags
    )
    const { currentCard, setCurrentCard, charId, charName, unloadCharacter } =
        Characters.useCharacterStore(
            useShallow((state) => ({
                charId: state.id,
                currentCard: state.card,
                setCurrentCard: state.setCard,
                charName: state.card?.name,
                unloadCharacter: state.unloadCard,
            }))
        )

    const [characterCard, setCharacterCard] = useState<CharacterCardData | undefined>(currentCard)
    const descriptionTokens = useDebounceTokenizer(characterCard?.description ?? '', 300)
    const { chat, unloadChat } = Chats.useChat()
    const { data: backgroundImage } = useAsyncLiveQuery(
        `character:background:${charId ?? -1}`,
        () => Characters.db.query.backgroundImage(charId ?? -1),
        ['characters'],
        undefined
    )
    const { data: lorebooks } = useAsyncLiveQuery(
        'lorebooks:summary',
        Lorebooks.db.query.summaryList,
        ['lorebooks', 'lorebook_entries', 'character_lorebooks', 'characters'],
        noLorebooks
    )
    const setShowViewer = useAvatarViewerStore((state) => state.setShow)
    const [edited, setEdited] = useState(false)
    const [altSwipeIndex, setAltSwipeIndex] = useState(0)

    const setCharacterCardEdited = (card: CharacterCardData) => {
        if (!edited) setEdited(true)
        setCharacterCard(card)
    }

    useEffect(() => {
        if (!edited) setCharacterCard(currentCard)
    }, [currentCard, edited])

    usePreventRemove(edited, ({ data }) => {
        if (!charId) return
        Alert.alert({
            title: `Unsaved Changes`,
            description: `You have unsaved changes, leaving now will discard your progress.`,
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Save',
                    onPress: async () => {
                        if (await handleSaveCard()) navigation.dispatch(data.action)
                    },
                },
                {
                    label: 'Discard Changes',
                    onPress: () => {
                        navigation.dispatch(data.action)
                    },
                    type: 'warning',
                },
            ],
        })
    })

    const handleExportCard = async () => {
        if (!charId) return
        try {
            const filename = await Characters.exportCharacter(charId)
            Logger.infoToast(`Saved "${filename}" to Downloads`)
        } catch (e) {
            Logger.errorToast('Failed to export character')
            Logger.error(`Character export failed: ${e}`)
        }
    }

    const handleSaveCard = async () => {
        if (!characterCard || !charId) return false
        const saved = await Characters.db.mutate.updateCard(characterCard, charId)
        if (!saved) {
            Logger.errorToast('Failed to save card')
            return false
        }
        await setCurrentCard(charId)
        setEdited(false)
        Logger.infoToast('Card Saved!')
        return true
    }

    const handleDeleteCard = () => {
        Alert.alert({
            title: `Delete Character`,
            description: `Are you sure you want to delete '${charName}'? This cannot be undone.`,
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Delete Character',
                    onPress: async () => {
                        try {
                            await Characters.db.mutate.deleteCard(charId ?? -1)
                            unloadCharacter()
                            unloadChat()
                            setEdited(false)
                            Logger.infoToast(`Deleted character: ${charName}`)
                            router.replace('/')
                        } catch (error) {
                            Logger.errorToast('Failed to delete character')
                            Logger.error(`Character deletion failed: ${error}`)
                        }
                    },
                    type: 'warning',
                },
            ],
        })
    }

    useEffect(() => {
        return () => {
            if (!chat) unloadCharacter()
        }
    }, [chat, unloadCharacter])

    const handleDeleteImage = () => {
        Alert.alert({
            title: `Delete Image`,
            description: `Are you sure you want to delete this image? This cannot be undone.`,
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Delete Image',
                    onPress: async () => {
                        if (!characterCard || !charId) return
                        const oldImageId = characterCard.image_id
                        const emptyImageId = Date.now()
                        try {
                            await Characters.db.mutate.updateCardField(
                                'image_id',
                                emptyImageId,
                                charId
                            )
                            await Characters.deleteImage(oldImageId)
                            const updated = { ...characterCard, image_id: emptyImageId }
                            setCharacterCard(updated)
                            Characters.useCharacterStore.getState().updateCard(updated)
                        } catch (error) {
                            Logger.errorToast('Failed to delete character image')
                            Logger.error(`Image deletion failed: ${error}`)
                        }
                    },
                    type: 'warning',
                },
            ],
        })
    }

    const handleImportImage = () => {
        DocumentPicker.getDocumentAsync({
            copyToCacheDirectory: true,
            type: 'image/*',
        }).then((result: DocumentPicker.DocumentPickerResult) => {
            if (result.canceled || !charId) return
            Characters.useCharacterStore.getState().updateImage(result.assets[0].uri)
        })
    }

    const handleAddAltMessage = async () => {
        if (!charId || !characterCard) return
        const id = await Characters.db.mutate.addAltGreeting(charId)
        await setCurrentCard(charId)

        // optimistically update editor state

        const greetings = [
            ...(characterCard?.alternate_greetings ?? []),
            { id: id, greeting: '', character_id: charId },
        ]
        setCharacterCardEdited({ ...characterCard, alternate_greetings: greetings })
        if (characterCard.alternate_greetings.length !== 0) {
            setAltSwipeIndex(altSwipeIndex + 1)
        }
    }

    const handleGenerateAltMessage = async () => {
        if (edited && !(await handleSaveCard())) return
        router.push('/characters/greetings')
    }

    const isLorebookLinked = (item: LorebookListItem) => {
        return item.lorebooks.some((link) => link.character_id === charId)
    }

    const linkedLorebooks = lorebooks.filter(isLorebookLinked)
    const availableLorebooks = lorebooks.filter((item) => !isLorebookLinked(item))

    const handleLinkLorebook = async (item: LorebookListItem) => {
        if (!charId) return
        await Lorebooks.db.mutate.linkToCharacter({
            characterId: charId,
            lorebookId: item.id,
        })
        Logger.infoToast(`Linked '${item.name}'`)
    }

    const handleUnlinkLorebook = async (item: LorebookListItem) => {
        if (!charId) return
        await Lorebooks.db.mutate.unlinkFromCharacter({
            characterId: charId,
            lorebookId: item.id,
        })
        Logger.infoToast(`Unlinked '${item.name}'`)
    }

    const deleteAltMessageRoutine = async () => {
        const id = characterCard?.alternate_greetings[altSwipeIndex].id
        if (!id || !charId) {
            Logger.errorToast('Error deleting swipe')
            return
        }
        await Characters.db.mutate.deleteAltGreeting(id)
        await setCurrentCard(charId)
        const greetings = [...(characterCard?.alternate_greetings ?? [])].filter(
            (item) => item.id !== id
        )
        setAltSwipeIndex(0)
        setCharacterCardEdited({ ...characterCard, alternate_greetings: greetings })
    }

    const handleDeleteAltMessage = async () => {
        Alert.alert({
            title: `Delete Alternate Message`,
            description: `Are you sure you want to delete this alternate message? This cannot be undone.`,
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Delete',
                    onPress: async () => {
                        await deleteAltMessageRoutine()
                    },
                    type: 'warning',
                },
            ],
        })
    }

    if (!charId) return <Redirect href=".." />
    return (
        <SafeAreaView style={{ flex: 1 }} edges={['bottom']}>
            <ImageBackground
                cachePolicy="none"
                style={styles.mainContainer}
                source={{
                    uri: backgroundImage ? Characters.getImageDir(backgroundImage) : '',
                }}>
                <HeaderTitle title="Edit Character" />
                <AvatarViewer editorButton={false} />

                {characterCard && (
                    <KeyboardAwareScrollView
                        bottomOffset={16}
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="always"
                        contentContainerStyle={{ rowGap: 8, paddingBottom: 24 }}>
                        <View style={styles.characterHeader}>
                            <ContextMenu
                                placement="right"
                                buttons={[
                                    {
                                        label: 'Change Image',
                                        icon: 'picture',
                                        onPress: (close) => {
                                            close()
                                            handleImportImage()
                                        },
                                    },
                                    {
                                        label: 'Change Background',
                                        icon: 'picture',
                                        onPress: async (close) => {
                                            close()
                                            await Characters.importBackground(
                                                charId,
                                                characterCard.background_image
                                            )
                                        },
                                    },

                                    {
                                        label: 'View Image',
                                        icon: 'search',
                                        onPress: (close) => {
                                            close()
                                            setShowViewer(true)
                                        },
                                    },
                                    {
                                        label: 'Delete Image',
                                        icon: 'delete',
                                        onPress: (close) => {
                                            close()
                                            handleDeleteImage()
                                        },
                                        variant: 'warning',
                                    },
                                    {
                                        label: 'Remove Background',
                                        icon: 'delete',
                                        onPress: (close) => {
                                            close()
                                            if (backgroundImage)
                                                Characters.deleteBackground(charId, backgroundImage)
                                        },
                                        disabled: !backgroundImage,
                                        variant: 'warning',
                                    },
                                ]}>
                                <Avatar
                                    targetImage={Characters.getImageDir(
                                        currentCard?.image_id ?? -1
                                    )}
                                    style={styles.avatar}
                                />
                                <AntDesign
                                    name="edit"
                                    color={color.text._100}
                                    style={styles.editHover}
                                />
                            </ContextMenu>

                            <View style={styles.characterHeaderInfo}>
                                <View style={styles.buttonContainer}>
                                    <ThemedButton
                                        iconName="delete"
                                        iconSize={20}
                                        variant="critical"
                                        label="Delete"
                                        onPress={handleDeleteCard}
                                    />
                                    {!edited && (
                                        <ThemedButton
                                            iconName="upload"
                                            iconSize={20}
                                            label="Export"
                                            onPress={handleExportCard}
                                            variant="secondary"
                                        />
                                    )}
                                    {edited && (
                                        <ThemedButton
                                            iconName="save"
                                            iconSize={20}
                                            label="Save"
                                            onPress={handleSaveCard}
                                            variant="secondary"
                                        />
                                    )}
                                </View>
                                <ThemedTextInput
                                    onChangeText={(mes) => {
                                        setCharacterCardEdited({
                                            ...characterCard,
                                            name: mes,
                                        })
                                    }}
                                    value={characterCard?.name}
                                />
                            </View>
                        </View>

                        <ThemedTextInput
                            scrollEnabled
                            label={`Description Tokens: ${descriptionTokens}`}
                            multiline
                            containerStyle={styles.input}
                            numberOfLines={16}
                            onChangeText={(mes) => {
                                setCharacterCardEdited({
                                    ...characterCard,
                                    description: mes,
                                })
                            }}
                            value={characterCard?.description}
                        />

                        <ThemedTextInput
                            label="First Message"
                            multiline
                            containerStyle={styles.input}
                            onChangeText={(mes) => {
                                setCharacterCardEdited({
                                    ...characterCard,
                                    first_mes: mes,
                                })
                            }}
                            value={characterCard?.first_mes}
                            numberOfLines={16}
                        />
                        <View style={styles.input}>
                            <View
                                style={{
                                    flexDirection: 'row',
                                    justifyContent: 'space-between',
                                    paddingBottom: 12,
                                }}>
                                <Text style={{ color: color.text._100 }}>
                                    Alternate Greeting{'   '}
                                    {characterCard.alternate_greetings.length !== 0 && (
                                        <Text
                                            style={{
                                                color: color.text._100,
                                            }}>
                                            {altSwipeIndex + 1} /{' '}
                                            {characterCard.alternate_greetings.length}
                                        </Text>
                                    )}
                                </Text>

                                <View style={{ flexDirection: 'row', columnGap: 32 }}>
                                    <TouchableOpacity onPress={handleDeleteAltMessage}>
                                        {characterCard.alternate_greetings.length !== 0 && (
                                            <AntDesign
                                                color={color.error._400}
                                                name="delete"
                                                size={20}
                                            />
                                        )}
                                    </TouchableOpacity>
                                    {characterCard.alternate_greetings.length > 0 && (
                                        <TouchableOpacity
                                            onPress={() =>
                                                setAltSwipeIndex(Math.max(altSwipeIndex - 1, 0))
                                            }>
                                            <AntDesign
                                                color={
                                                    altSwipeIndex === 0
                                                        ? color.text._700
                                                        : color.text._100
                                                }
                                                name="left"
                                                size={20}
                                            />
                                        </TouchableOpacity>
                                    )}
                                    {altSwipeIndex ===
                                        characterCard.alternate_greetings.length - 1 ||
                                    characterCard.alternate_greetings.length === 0 ? (
                                        <TouchableOpacity onPress={handleAddAltMessage}>
                                            <AntDesign
                                                color={color.text._100}
                                                name="plus"
                                                size={20}
                                            />
                                        </TouchableOpacity>
                                    ) : (
                                        <TouchableOpacity
                                            onPress={() =>
                                                setAltSwipeIndex(
                                                    Math.min(
                                                        altSwipeIndex + 1,
                                                        characterCard.alternate_greetings.length - 1
                                                    )
                                                )
                                            }>
                                            <AntDesign
                                                color={color.text._100}
                                                name="right"
                                                size={20}
                                            />
                                        </TouchableOpacity>
                                    )}
                                </View>
                            </View>

                            <ThemedButton
                                label="Generate Greeting"
                                iconName="message"
                                variant="secondary"
                                onPress={handleGenerateAltMessage}
                                buttonStyle={{ marginBottom: spacing.m }}
                            />

                            {characterCard.alternate_greetings.length !== 0 ? (
                                <ThemedTextInput
                                    multiline
                                    numberOfLines={16}
                                    onChangeText={(mes) => {
                                        const greetings = [...characterCard.alternate_greetings]
                                        greetings[altSwipeIndex].greeting = mes
                                        setCharacterCardEdited({
                                            ...characterCard,
                                            alternate_greetings: greetings,
                                        })
                                    }}
                                    value={
                                        characterCard?.alternate_greetings?.[altSwipeIndex]
                                            .greeting ?? ''
                                    }
                                />
                            ) : (
                                <Text
                                    style={{
                                        borderColor: color.neutral._400,
                                        borderWidth: 1,
                                        borderRadius: 8,
                                        padding: spacing.m,
                                        color: color.text._500,
                                        fontStyle: 'italic',
                                    }}>
                                    No Alternate Greetings
                                </Text>
                            )}
                        </View>

                        <ThemedTextInput
                            label="Personality"
                            multiline
                            containerStyle={styles.input}
                            numberOfLines={4}
                            onChangeText={(mes) => {
                                setCharacterCardEdited({
                                    ...characterCard,
                                    personality: mes,
                                })
                            }}
                            value={characterCard?.personality}
                        />

                        <ThemedTextInput
                            label="Scenario"
                            multiline
                            containerStyle={styles.input}
                            onChangeText={(mes) => {
                                setCharacterCardEdited({
                                    ...characterCard,
                                    scenario: mes,
                                })
                            }}
                            value={characterCard?.scenario}
                            numberOfLines={4}
                        />

                        <ThemedTextInput
                            label="Example Messages"
                            multiline
                            containerStyle={styles.input}
                            onChangeText={(mes) => {
                                setCharacterCardEdited({
                                    ...characterCard,
                                    mes_example: mes,
                                })
                            }}
                            value={characterCard?.mes_example}
                            numberOfLines={16}
                        />

                        <View style={styles.input}>
                            <ThemedSwitch
                                label="Disable System Prompt Override"
                                description="When this is off, a non-empty character override replaces the Formatting system prompt. Turn it on to ignore this character's override."
                                value={!characterCard.system_prompt_override_enabled}
                                onChangeValue={(disabled) => {
                                    setCharacterCardEdited({
                                        ...characterCard,
                                        system_prompt_override_enabled: !disabled,
                                    })
                                }}
                            />
                            <ThemedTextInput
                                label="System Prompt Override"
                                multiline
                                value={characterCard.system_prompt}
                                onChangeText={(mes) => {
                                    setCharacterCardEdited({
                                        ...characterCard,
                                        system_prompt: mes,
                                    })
                                }}
                                numberOfLines={8}
                            />
                        </View>

                        <StringArrayEditor
                            label="Tags"
                            containerStyle={styles.input}
                            suggestions={data.data
                                .map((item) => item.tag)
                                .filter(
                                    (a) => !characterCard?.tags.some((item) => item.tag.tag === a)
                                )}
                            showSuggestionsOnEmpty
                            value={characterCard?.tags.map((item) => item.tag.tag) ?? []}
                            setValue={(value) => {
                                const newTags = value
                                    .filter((v) => !characterCard.tags.some((a) => a.tag.tag === v))
                                    .map((a) => {
                                        const existing = data.data.filter(
                                            (item) => item.tag === a
                                        )?.[0]
                                        if (existing) {
                                            return { tag_id: existing.id, tag: existing }
                                        }
                                        return { tag_id: -1, tag: { tag: a, id: -1 } }
                                    })
                                setCharacterCardEdited({
                                    ...characterCard,
                                    tags: [
                                        ...characterCard.tags.filter((v) =>
                                            value.some((a) => a === v.tag.tag)
                                        ),
                                        ...newTags,
                                    ],
                                })
                            }}
                        />

                        <View style={styles.input}>
                            <Text style={styles.sectionLabel}>Lorebooks</Text>
                            {linkedLorebooks.length > 0 ? (
                                <>
                                    <Text style={styles.helperText}>
                                        {characterCard.name} is linked to{' '}
                                        {linkedLorebooks.map((item) => item.name).join(', ')}.
                                    </Text>
                                    <View style={styles.lorebookList}>
                                        {linkedLorebooks.map((item) => (
                                            <View key={item.id} style={styles.lorebookRow}>
                                                <View style={{ flex: 1 }}>
                                                    <Text
                                                        numberOfLines={1}
                                                        style={styles.lorebookName}>
                                                        {item.name}
                                                    </Text>
                                                    <Text style={styles.helperText}>
                                                        {item.entryCount}{' '}
                                                        {item.entryCount === 1
                                                            ? 'entry'
                                                            : 'entries'}
                                                    </Text>
                                                </View>
                                                <ThemedButton
                                                    iconName="close"
                                                    iconSize={18}
                                                    variant="tertiary"
                                                    buttonStyle={{ borderWidth: 0 }}
                                                    onPress={() => handleUnlinkLorebook(item)}
                                                />
                                            </View>
                                        ))}
                                    </View>
                                </>
                            ) : (
                                <Text style={styles.helperText}>
                                    {characterCard.name} is not linked to any lorebooks.
                                </Text>
                            )}

                            <DropdownSheet
                                data={availableLorebooks}
                                onChangeValue={handleLinkLorebook}
                                labelExtractor={(item) => item.name}
                                search
                                placeholder={
                                    availableLorebooks.length > 0
                                        ? 'Add Lorebook...'
                                        : 'No Lorebooks Available'
                                }
                                modalTitle="Add Lorebook"
                                style={{ marginTop: spacing.m }}
                            />
                        </View>
                    </KeyboardAwareScrollView>
                )}
            </ImageBackground>
        </SafeAreaView>
    )
}

const useStyles = () => {
    const { color, spacing, borderRadius } = Theme.useTheme()
    return StyleSheet.create({
        mainContainer: {
            flex: 1,
            paddingHorizontal: spacing.m,
            paddingTop: spacing.m,
            paddingBottom: spacing.s,
        },

        characterHeader: {
            alignContent: 'flex-start',
            borderRadius: borderRadius.xl,
            flexDirection: 'row',
            alignItems: 'center',
            backgroundColor: color.neutral._100,
            paddingVertical: 12,
            paddingHorizontal: 12,
        },

        characterHeaderInfo: {
            marginLeft: spacing.xl2,
            rowGap: 12,
            flex: 1,
        },

        input: {
            backgroundColor: color.neutral._100,
            paddingVertical: 12,
            paddingHorizontal: 12,
            borderRadius: 8,
        },

        sectionLabel: {
            color: color.text._100,
            paddingBottom: spacing.m,
        },

        helperText: {
            color: color.text._500,
        },

        lorebookList: {
            rowGap: spacing.m,
            marginTop: spacing.m,
        },

        lorebookRow: {
            flexDirection: 'row',
            alignItems: 'center',
            borderColor: color.neutral._300,
            borderWidth: 1,
            borderRadius: borderRadius.m,
            paddingVertical: spacing.m,
            paddingLeft: spacing.l,
        },

        lorebookName: {
            color: color.text._100,
        },

        buttonContainer: {
            justifyContent: 'flex-start',
            flexDirection: 'row',
            columnGap: 4,
        },

        avatar: {
            width: 80,
            height: 80,
            borderRadius: borderRadius.xl2,
            borderColor: color.primary._500,
            borderWidth: 2,
        },

        editHover: {
            position: 'absolute',
            left: '75%',
            top: '75%',
            padding: spacing.m,
            borderColor: color.text._700,
            borderWidth: 1,
            backgroundColor: color.primary._300,
            borderRadius: borderRadius.l,
        },
    })
}

export default ChracterEditorScreen
