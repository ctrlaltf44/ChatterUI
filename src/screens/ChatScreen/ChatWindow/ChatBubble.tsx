import { Keyboard, Pressable, View } from 'react-native'
import { useShallow } from 'zustand/react/shallow'

import { Chats } from '@lib/state/Chat'
import { useChatSelectionStore } from '@lib/state/components/ChatSelection'
import { Theme } from '@lib/theme/ThemeManager'

import ChatAttachments from './ChatAttachments'
import { useChatEditorStore } from './ChatEditor'
import ChatQuickActions, { useChatActionsState } from './ChatQuickActions'
import ChatSwipes from './ChatSwipes'
import ChatText from './ChatText'
import ChatTextLast from './ChatTextLast'

type ChatTextProps = {
    index: number
    nowGenerating: boolean
    isLastMessage: boolean
    isGreeting: boolean
    onSelectionEnd?: () => void
    onSelectionMove?: (pageY: number) => void
}

const ChatBubble: React.FC<ChatTextProps> = ({
    index,
    nowGenerating,
    isLastMessage,
    isGreeting,
    onSelectionEnd,
    onSelectionMove,
}) => {
    const message = Chats.useEntryData(index)
    const { color, spacing, borderRadius } = Theme.useTheme()

    const { setShowOptions } = useChatActionsState(
        useShallow((state) => ({
            setShowOptions: state.setActiveIndex,
        }))
    )
    const { selectionActive, selected, startSelection, toggleSelection } = useChatSelectionStore(
        useShallow((state) => ({
            selectionActive: state.active,
            selected: state.selectedIndices.includes(index),
            startSelection: state.start,
            toggleSelection: state.toggle,
        }))
    )

    const hideEditor = useChatEditorStore((state) => state.hide)
    const handleStartSelection = () => {
        if (nowGenerating) return
        Keyboard.dismiss()
        setShowOptions(undefined)
        hideEditor()
        startSelection(index)
    }

    const hasSwipes = message?.swipes?.length > 1
    const showSwipe =
        !selectionActive && !message.is_user && isLastMessage && (hasSwipes || !isGreeting)

    return (
        <View>
            <Pressable
                accessibilityActions={[
                    {
                        name: 'activate',
                        label: selected ? 'Deselect message' : 'Select message',
                    },
                ]}
                accessibilityHint={
                    selectionActive
                        ? 'Double tap to toggle selection'
                        : 'Double tap for message actions; long press to select'
                }
                accessibilityLabel={`${message.name}, message ${index}`}
                accessibilityRole={selectionActive ? 'checkbox' : 'button'}
                accessibilityState={{ checked: selectionActive ? selected : undefined }}
                onAccessibilityAction={() => {
                    if (nowGenerating) return
                    if (selectionActive) toggleSelection(index)
                    else handleStartSelection()
                }}
                onPress={(event) => {
                    Keyboard.dismiss()
                    if (selectionActive) {
                        toggleSelection(index)
                        return
                    }
                    setShowOptions(
                        nowGenerating ? undefined : index,
                        nowGenerating
                            ? undefined
                            : {
                                  x: event.nativeEvent.pageX,
                                  y: event.nativeEvent.pageY,
                              }
                    )
                }}
                onTouchMove={(event) => {
                    if (selectionActive) onSelectionMove?.(event.nativeEvent.pageY)
                }}
                onPressOut={onSelectionEnd}
                style={{
                    backgroundColor: selected ? color.error._500 + '4d' : color.neutral._200,
                    borderColor: selected ? color.error._300 : color.neutral._200,
                    borderWidth: selected ? 2 : 1,
                    marginBottom: showSwipe ? 0 : 4,
                    paddingVertical: spacing.sm,
                    paddingHorizontal: spacing.m,
                    minHeight: 40,
                    borderRadius: borderRadius.m,
                    shadowColor: color.shadow,
                    boxShadow: [
                        {
                            offsetX: 1,
                            offsetY: 1,
                            spreadDistance: 2,
                            color: color.shadow,
                            blurRadius: 4,
                        },
                    ],
                }}
                onLongPress={handleStartSelection}>
                {isLastMessage ? (
                    <ChatTextLast nowGenerating={nowGenerating} index={index} />
                ) : (
                    <ChatText nowGenerating={nowGenerating} index={index} />
                )}
                <ChatAttachments index={index} />
                <View
                    style={{
                        flexDirection: 'row',
                    }}>
                    {!selectionActive && (
                        <ChatQuickActions
                            nowGenerating={nowGenerating}
                            isLastMessage={isLastMessage}
                            index={index}
                        />
                    )}
                </View>
            </Pressable>
            {showSwipe && (
                <ChatSwipes index={index} nowGenerating={nowGenerating} isGreeting={isGreeting} />
            )}
        </View>
    )
}

export default ChatBubble
