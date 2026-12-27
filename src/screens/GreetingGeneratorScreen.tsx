import { usePreventRemove } from '@react-navigation/core'
import { Redirect, useNavigation, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useShallow } from 'zustand/react/shallow'

import ThemedButton from '@components/buttons/ThemedButton'
import ThemedTextInput from '@components/input/ThemedTextInput'
import Alert from '@components/views/Alert'
import HeaderTitle from '@components/views/HeaderTitle'
import { generateGreetingDraft } from '@lib/engine/Inference'
import { Characters } from '@lib/state/Characters'
import { useInference } from '@lib/state/Chat'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'
import { convertToFormatInstruct } from '@lib/utils/TextFormat'

const GreetingGeneratorScreen = () => {
    const router = useRouter()
    const navigation = useNavigation()
    const styles = useStyles()
    const { spacing } = Theme.useTheme()
    const { charId, characterCard, setCurrentCard } = Characters.useCharacterStore(
        useShallow((state) => ({
            charId: state.id,
            characterCard: state.card,
            setCurrentCard: state.setCard,
        }))
    )
    const [direction, setDirection] = useState('')
    const [draft, setDraft] = useState('')
    const [generating, setGenerating] = useState(false)
    const [saved, setSaved] = useState(false)
    const requestRef = useRef<{ id: number; abort?: () => void | Promise<void> } | undefined>(
        undefined
    )
    const mountedRef = useRef(true)

    useEffect(() => {
        return () => {
            mountedRef.current = false
            const request = requestRef.current
            if (request?.abort) Promise.resolve(request.abort()).catch(() => undefined)
        }
    }, [])

    usePreventRemove(!!draft.trim() && !saved, ({ data }) => {
        Alert.alert({
            title: 'Discard Greeting',
            description: 'You have an unsaved generated greeting.',
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Discard',
                    onPress: () => {
                        navigation.dispatch(data.action)
                    },
                    type: 'warning',
                },
            ],
        })
    })

    const handleGenerate = async () => {
        const id = Date.now()
        setGenerating(true)
        setDraft('')
        const ownsRequest = () => mountedRef.current && requestRef.current?.id === id
        requestRef.current = { id }
        const started = await generateGreetingDraft({
            direction: direction,
            onData: (text) => {
                if (ownsRequest()) setDraft(convertToFormatInstruct(text))
            },
            onEnd: (text) => {
                if (!ownsRequest()) return
                requestRef.current = undefined
                setDraft(convertToFormatInstruct(text))
                setGenerating(false)
            },
            onError: () => {
                if (!ownsRequest()) return
                requestRef.current = undefined
                setGenerating(false)
            },
        })
        if (ownsRequest()) {
            requestRef.current.abort = useInference.getState().abortFunction
            if (!started) {
                requestRef.current = undefined
                setGenerating(false)
            }
        }
    }

    const handleCancel = () => {
        const request = requestRef.current
        requestRef.current = undefined
        if (generating && request?.abort)
            Promise.resolve(request.abort()).catch((error) =>
                Logger.error('Cancel generation failed: ' + error)
            )
        setSaved(true)
        setDraft('')
        setTimeout(() => router.back(), 0)
    }

    const handleSave = async () => {
        if (!charId) return
        const text = draft.trim()
        if (!text) {
            Logger.warnToast('No greeting to add')
            return
        }
        try {
            await Characters.db.mutate.addAltGreeting(charId, text)
            await setCurrentCard(charId)
        } catch (error) {
            Logger.errorToast('Failed to add greeting')
            Logger.error('Greeting save failed: ' + error)
            return
        }
        setSaved(true)
        setDraft('')
        Logger.infoToast('Greeting added')
        setTimeout(() => router.back(), 0)
    }

    if (!charId || !characterCard) return <Redirect href=".." />

    return (
        <SafeAreaView edges={['bottom']} style={styles.container}>
            <HeaderTitle title="Generate Greeting" />
            <KeyboardAwareScrollView
                style={{ flex: 1 }}
                contentContainerStyle={styles.content}
                keyboardShouldPersistTaps="handled">
                <View>
                    <Text style={styles.characterName}>{characterCard.name}</Text>
                    <Text style={styles.helperText}>
                        Uses the character card, main first message, and up to 2 alternate
                        greetings.
                    </Text>
                </View>

                <ThemedTextInput
                    label="Direction"
                    value={direction}
                    onChangeText={setDirection}
                    placeholder="Describe the scene, tone, or setup..."
                    numberOfLines={5}
                    multiline
                />

                <ThemedButton
                    label={generating ? 'Generating...' : draft ? 'Retry' : 'Generate'}
                    iconName={draft ? 'reload' : 'message'}
                    variant={generating ? 'disabled' : 'primary'}
                    onPress={handleGenerate}
                />

                <ThemedTextInput
                    label="Generated Greeting"
                    value={draft}
                    onChangeText={setDraft}
                    placeholder="Generated greeting will appear here."
                    numberOfLines={18}
                    multiline
                    containerStyle={{ minHeight: 360 }}
                    editable={!generating}
                    style={{ minHeight: 320 }}
                />
            </KeyboardAwareScrollView>

            <View style={[styles.footer, { columnGap: spacing.m }]}>
                <ThemedButton
                    label="Cancel"
                    iconName="close"
                    variant="secondary"
                    onPress={handleCancel}
                    buttonStyle={{ flex: 1 }}
                />
                <ThemedButton
                    label="Add Greeting"
                    iconName="plus"
                    variant={!draft.trim() || generating ? 'disabled' : 'primary'}
                    onPress={handleSave}
                    buttonStyle={{ flex: 1 }}
                />
            </View>
        </SafeAreaView>
    )
}

const useStyles = () => {
    const { color, spacing } = Theme.useTheme()
    return StyleSheet.create({
        container: {
            flex: 1,
            backgroundColor: color.neutral._100,
        },
        content: {
            rowGap: spacing.xl,
            paddingHorizontal: spacing.xl,
            paddingTop: spacing.xl,
            paddingBottom: spacing.xl3,
        },
        characterName: {
            color: color.text._100,
            fontSize: 22,
            fontWeight: '600',
        },
        helperText: {
            color: color.text._500,
            marginTop: spacing.s,
        },
        footer: {
            flexDirection: 'row',
            paddingHorizontal: spacing.xl,
            paddingTop: spacing.m,
            paddingBottom: spacing.xl,
            borderTopColor: color.neutral._300,
            borderTopWidth: 1,
        },
    })
}

export default GreetingGeneratorScreen
