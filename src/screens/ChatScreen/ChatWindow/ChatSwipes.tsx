import { AntDesign } from '@expo/vector-icons'
import React from 'react'
import { StyleSheet, Text, TouchableOpacity, View } from 'react-native'

import { continueResponse, generateResponse, regenerateResponse } from '@lib/engine/Inference'
import { Chats } from '@lib/state/Chat'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'
import { importGenerationSettingsBundle } from '@lib/utils/GenerationSettingsBundle'

const DEV_BRIDGE_URL = 'http://127.0.0.1:8765'

type SwipesProps = {
    nowGenerating: boolean
    isGreeting: boolean
    index: number
}

const ChatSwipes: React.FC<SwipesProps> = ({ nowGenerating, isGreeting, index }) => {
    const styles = useStyles()
    const { color } = Theme.useTheme()

    const { swipeChat, addSwipe } = Chats.useSwipes()
    const { swipeText, swipeId, swipeIndex, swipesLength } = Chats.useSwipeData(index)

    const handleSwipeLeft = () => {
        swipeChat(index, -1, { wrap: isGreeting })
    }

    const handleSwipeRight = async (message: string) => {
        const atLimit = await swipeChat(index, 1, { wrap: isGreeting })
        if (atLimit && !isGreeting) {
            const id = await addSwipe(index, message)
            if (!id) return
            if (message) continueResponse(id)
            else generateResponse(id)
        }
    }

    const isFirstSwipe = swipeIndex === 0

    const handleLoadDevPreset = async () => {
        try {
            const response = await fetch(`${DEV_BRIDGE_URL}/preset`)
            if (!response.ok) throw new Error(`Bridge returned ${response.status}`)
            const result = await importGenerationSettingsBundle(await response.json())
            Logger.infoToast(`Loaded ${result.promptPresetName}`)
        } catch (error) {
            Logger.errorToast(`Failed to load test preset: ${error}`)
        }
    }

    const handleSendDevResponse = async () => {
        try {
            const response = await fetch(`${DEV_BRIDGE_URL}/response`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    text: swipeText ?? '',
                    swipeIndex: swipeIndex,
                    swipesLength: swipesLength,
                    createdAt: new Date().toISOString(),
                }),
            })
            if (!response.ok) throw new Error(`Bridge returned ${response.status}`)
            Logger.infoToast('Sent raw response to test bridge')
        } catch (error) {
            Logger.errorToast(`Failed to send test response: ${error}`)
        }
    }

    return (
        <View style={styles.swipesItem}>
            <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Previous response"
                accessibilityState={{ disabled: nowGenerating || (!isGreeting && isFirstSwipe) }}
                style={styles.swipeButton}
                onPress={handleSwipeLeft}
                disabled={nowGenerating || (!isGreeting && isFirstSwipe)}>
                <AntDesign
                    name="left"
                    size={20}
                    color={
                        (!isGreeting && isFirstSwipe) || nowGenerating
                            ? color.text._600
                            : color.text._300
                    }
                />
            </TouchableOpacity>

            {index !== 0 && (
                <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Regenerate response"
                    accessibilityHint="Long press to regenerate without replacing the current response"
                    accessibilityState={{ disabled: nowGenerating }}
                    onPress={() => swipeId && regenerateResponse(swipeId)}
                    onLongPress={() => swipeId && regenerateResponse(swipeId, false)}
                    disabled={nowGenerating}
                    style={styles.swipeButton}>
                    <AntDesign
                        name="retweet"
                        size={20}
                        color={nowGenerating ? color.text._600 : color.text._300}
                    />
                </TouchableOpacity>
            )}

            <Text style={styles.swipeText}>
                {swipeIndex + 1} / {swipesLength}
            </Text>

            {__DEV__ && (
                <>
                    <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel="Load latest test preset"
                        disabled={nowGenerating}
                        onPress={handleLoadDevPreset}
                        style={styles.devButton}>
                        <Text style={styles.devButtonText}>LOAD</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                        accessibilityRole="button"
                        accessibilityLabel="Send raw response to test bridge"
                        disabled={nowGenerating}
                        onPress={handleSendDevResponse}
                        style={styles.devButton}>
                        <Text style={styles.devButtonText}>SEND</Text>
                    </TouchableOpacity>
                </>
            )}

            {index !== 0 && (
                <TouchableOpacity
                    accessibilityRole="button"
                    accessibilityLabel="Continue response"
                    accessibilityState={{ disabled: nowGenerating }}
                    onPress={() => swipeId && continueResponse(swipeId)}
                    disabled={nowGenerating}
                    style={styles.swipeButton}>
                    <AntDesign
                        name="forward"
                        size={20}
                        color={nowGenerating ? color.text._600 : color.text._300}
                    />
                </TouchableOpacity>
            )}

            <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Next response"
                accessibilityHint="Long press to continue from the current response"
                accessibilityState={{ disabled: nowGenerating }}
                style={styles.swipeButton}
                onPress={() => handleSwipeRight('')}
                onLongPress={() => handleSwipeRight(swipeText ?? '')}
                disabled={nowGenerating}>
                <AntDesign
                    name="right"
                    size={20}
                    color={nowGenerating ? color.text._400 : color.text._300}
                />
            </TouchableOpacity>
        </View>
    )
}

export default ChatSwipes

const useStyles = () => {
    const { color, spacing } = Theme.useTheme()
    return StyleSheet.create({
        swipesItem: {
            flexDirection: 'row',
            justifyContent: 'space-evenly',
            flex: 1,
            marginTop: spacing.sm,
            zIndex: 32,
        },

        swipeText: {
            color: color.text._200,
            paddingVertical: spacing.sm,
            paddingHorizontal: spacing.m,
        },

        swipeButton: {
            alignItems: 'center',
            flex: 1,
            paddingVertical: spacing.sm,
        },

        devButton: {
            alignItems: 'center',
            justifyContent: 'center',
            paddingHorizontal: spacing.sm,
        },

        devButtonText: {
            color: color.primary._300,
            fontSize: 11,
            fontWeight: '700',
        },
    })
}
