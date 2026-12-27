import { setStringAsync } from 'expo-clipboard'
import React, { useCallback, useState } from 'react'
import { LayoutChangeEvent, Pressable, StyleSheet, useWindowDimensions, View } from 'react-native'
import { useMMKVBoolean } from 'react-native-mmkv'
import Animated, { ZoomIn, ZoomOut } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'

import ThemedButton from '@components/buttons/ThemedButton'
import Alert from '@components/views/Alert'
import Portal from '@components/views/Portal'
import { AppSettings } from '@lib/constants/GlobalValues'
import { useBackAction } from '@lib/hooks/BackAction'
import { Chats, useInference } from '@lib/state/Chat'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'

import { useChatEditorStore } from './ChatEditor'

interface OptionsStateProps {
    active?: {
        index: number
        x: number
        y: number
    }
    setActiveIndex: (n: number | undefined, anchor?: { x: number; y: number }) => void
}

useInference.subscribe(({ nowGenerating }) => {
    if (nowGenerating) {
        useChatActionsState.getState().setActiveIndex(undefined)
    }
})
export const useChatActionsState = create<OptionsStateProps>()((set) => ({
    setActiveIndex: (n, anchor) =>
        set((state) => {
            if (n === undefined) return { active: undefined }
            if (state.active?.index === n && !anchor) return { active: undefined }
            if (!anchor) return { active: undefined }
            return { active: { index: n, x: anchor.x, y: anchor.y } }
        }),
}))

interface ChatActionProps {
    index: number
    nowGenerating: boolean
    isLastMessage: boolean
}

const ChatQuickActions: React.FC<ChatActionProps> = ({ index, nowGenerating, isLastMessage }) => {
    const { active, setShowOptions } = useChatActionsState(
        useShallow((state) => ({
            setShowOptions: state.setActiveIndex,
            active: state.active,
        }))
    )
    const [menuSize, setMenuSize] = useState({ width: 0, height: 0 })
    const showEditor = useChatEditorStore((state) => state.show)
    const { color } = Theme.useTheme()
    const insets = useSafeAreaInsets()
    const { width: screenWidth, height: screenHeight } = useWindowDimensions()
    const [quickDelete] = useMMKVBoolean(AppSettings.QuickDelete)
    const { deleteEntry } = Chats.useEntry()
    const { chatId, loadChat } = Chats.useChat()
    const { swipe } = Chats.useSwipeData(index)
    const showOptions = active?.index === index

    const handleEnableEdit = () => {
        if (showOptions) setShowOptions(undefined)
        if (!nowGenerating) showEditor(index)
    }

    const handleFork = () => {
        if (!chatId) return
        Alert.alert({
            title: 'Fork Chat',
            description: 'This will create a clone of this chat from this message',
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Fork Chat',
                    onPress: async () => {
                        const newChatId = await Chats.db.mutate.cloneChatFromId(chatId, index + 1)
                        if (!newChatId) {
                            Logger.errorToast('Failed to clone chat')
                            return
                        }
                        setShowOptions(undefined)
                        loadChat(newChatId)
                    },
                },
            ],
        })
    }

    const backAction = useCallback(() => {
        if (!showOptions || !swipe) return false
        setShowOptions(undefined)
        return true
    }, [showOptions, setShowOptions, swipe])

    useBackAction(backAction)

    if (!swipe) return

    if (!active || active.index !== index || nowGenerating) return

    const safe = {
        top: insets.top + 8,
        bottom: screenHeight - insets.bottom - 8,
        left: insets.left + 8,
        right: screenWidth - insets.right - 8,
    }
    const menuWidth = menuSize.width || 208
    const menuHeight = menuSize.height || 48
    const left = Math.max(safe.left, Math.min(active.x - menuWidth / 2, safe.right - menuWidth))
    const below = active.y + 8
    const above = active.y - menuHeight - 8
    const preferredTop = below + menuHeight <= safe.bottom ? below : above
    const top = Math.max(safe.top, Math.min(preferredTop, safe.bottom - menuHeight))

    const handleLayout = (event: LayoutChangeEvent) => {
        const { width, height } = event.nativeEvent.layout
        if (Math.abs(width - menuSize.width) < 2 && Math.abs(height - menuSize.height) < 2) return
        setMenuSize({ width, height })
    }

    return (
        <Portal name={`chat-actions-${index}`}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setShowOptions(undefined)} />
            <Animated.View
                accessibilityRole="menu"
                accessibilityViewIsModal
                importantForAccessibility="yes"
                onLayout={handleLayout}
                entering={ZoomIn.duration(100)}
                exiting={ZoomOut.duration(100)}
                style={{
                    position: 'absolute',
                    top: top,
                    left: left,
                    flexDirection: 'row',
                    columnGap: 16,
                    alignItems: 'center',
                    paddingVertical: 4,
                    paddingHorizontal: 16,
                    borderRadius: 8,
                    borderWidth: 1,
                    borderColor: color.primary._500,
                    backgroundColor: color.neutral._100 + 'cc',
                    boxShadow: [
                        {
                            offsetX: 1,
                            offsetY: 1,
                            color: color.shadow,
                            spreadDistance: 1,
                            blurRadius: 4,
                        },
                    ],
                }}>
                {!(isLastMessage && nowGenerating) && (
                    <>
                        {quickDelete && (
                            <Animated.View
                                style={{ flexDirection: 'row' }}
                                entering={ZoomIn.duration(200)}
                                exiting={ZoomOut.duration(200)}>
                                <ThemedButton
                                    accessibilityLabel="Delete message"
                                    variant="tertiary"
                                    iconName="delete"
                                    iconSize={24}
                                    iconStyle={{
                                        color: color.error._400,
                                    }}
                                    onPress={() => {
                                        Alert.alert({
                                            title: 'Delete Message',
                                            description:
                                                'Delete this message? This cannot be undone.',
                                            buttons: [
                                                { label: 'Cancel' },
                                                {
                                                    label: 'Delete',
                                                    type: 'warning',
                                                    onPress: () => {
                                                        setShowOptions(undefined)
                                                        deleteEntry(index)
                                                    },
                                                },
                                            ],
                                        })
                                    }}
                                />
                                <View
                                    style={{
                                        borderColor: color.primary._500,
                                        borderLeftWidth: 1,
                                        marginLeft: 12,
                                        marginRight: 4,
                                    }}
                                />
                            </Animated.View>
                        )}

                        <Animated.View
                            entering={ZoomIn.duration(200)}
                            exiting={ZoomOut.duration(200)}>
                            <ThemedButton
                                accessibilityLabel="Fork chat from message"
                                variant="tertiary"
                                iconName="fork"
                                iconSize={22}
                                iconStyle={{
                                    color: color.text._500,
                                }}
                                onPress={handleFork}
                            />
                        </Animated.View>

                        <Animated.View
                            entering={ZoomIn.duration(200)}
                            exiting={ZoomOut.duration(200)}>
                            <ThemedButton
                                accessibilityLabel="Copy message"
                                variant="tertiary"
                                iconName="copy"
                                iconSize={22}
                                iconStyle={{
                                    color: color.text._500,
                                }}
                                onPress={() => {
                                    if (showOptions) setShowOptions(undefined)
                                    setStringAsync(swipe.swipe)
                                        .then(() => {
                                            Logger.infoToast('Copied')
                                        })
                                        .catch(() => {
                                            Logger.errorToast('Failed to copy to clipboard')
                                        })
                                }}
                            />
                        </Animated.View>

                        <Animated.View
                            entering={ZoomIn.duration(200)}
                            exiting={ZoomOut.duration(200)}>
                            <ThemedButton
                                accessibilityLabel="Edit message"
                                variant="tertiary"
                                iconName="edit"
                                iconSize={24}
                                iconStyle={{
                                    color: color.text._500,
                                }}
                                onPress={handleEnableEdit}
                            />
                        </Animated.View>
                    </>
                )}
            </Animated.View>
        </Portal>
    )
}

export default ChatQuickActions
