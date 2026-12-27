import React, { useCallback, useEffect, useRef } from 'react'
import { GestureResponderEvent, StyleSheet, View } from 'react-native'
import { useShallow } from 'zustand/react/shallow'

import { useInference } from '@lib/state/Chat'
import { useChatSelectionStore } from '@lib/state/components/ChatSelection'

import ChatBubble from './ChatBubble'
import ChatFrame from './ChatFrame'

type ChatItemProps = {
    index: number
    isLastMessage: boolean
    isGreeting: boolean
    onItemMeasured?: (index: number, layout: { y: number; height: number }) => void
    onRegisterMeasure?: (index: number, measure?: () => void) => void
    onSelectionEnd?: () => void
    onSelectionMove?: (pageY: number) => void
}

const ChatItem: React.FC<ChatItemProps> = ({
    index,
    isLastMessage,
    isGreeting,
    onItemMeasured,
    onRegisterMeasure,
    onSelectionEnd,
    onSelectionMove,
}) => {
    const nowGenerating = useInference((state) => state.nowGenerating)
    const { selectionActive, ignoreTapUntil, toggleSelection } = useChatSelectionStore(
        useShallow((state) => ({
            selectionActive: state.active,
            ignoreTapUntil: state.ignoreTapUntil,
            toggleSelection: state.toggle,
        }))
    )
    const itemRef = useRef<View>(null)
    const touchStartYRef = useRef(0)
    const touchMovedRef = useRef(false)
    const measure = useCallback(() => {
        itemRef.current?.measureInWindow((_x, y, _width, height) => {
            onItemMeasured?.(index, { y, height })
        })
    }, [index, onItemMeasured])

    useEffect(() => {
        onRegisterMeasure?.(index, measure)
        measure()
        return () => onRegisterMeasure?.(index)
    }, [index, measure, onRegisterMeasure])

    const handleSelectionStart = (event: GestureResponderEvent) => {
        touchStartYRef.current = event.nativeEvent.pageY
        touchMovedRef.current = false
    }

    const handleSelectionMoveAtY = (pageY: number) => {
        if (Math.abs(pageY - touchStartYRef.current) > 8) {
            touchMovedRef.current = true
        }
        if (!touchMovedRef.current) return
        onSelectionMove?.(pageY)
    }

    const handleSelectionMove = (event: GestureResponderEvent) => {
        handleSelectionMoveAtY(event.nativeEvent.pageY)
    }

    const handleSelectionRelease = () => {
        if (selectionActive && !nowGenerating && Date.now() >= ignoreTapUntil) {
            if (!touchMovedRef.current) toggleSelection(index)
        }
        onSelectionEnd?.()
    }

    return (
        <View
            ref={itemRef}
            onLayout={measure}
            onTouchStart={handleSelectionStart}
            onStartShouldSetResponderCapture={() => selectionActive}
            onMoveShouldSetResponderCapture={() => selectionActive}
            onResponderMove={handleSelectionMove}
            onResponderRelease={handleSelectionRelease}
            onResponderTerminate={onSelectionEnd}
            style={[styles.chatItem, { zIndex: index }]}>
            <ChatFrame index={index} nowGenerating={nowGenerating} isLast={isLastMessage}>
                <ChatBubble
                    nowGenerating={nowGenerating}
                    index={index}
                    isLastMessage={isLastMessage}
                    isGreeting={isGreeting}
                    onSelectionEnd={onSelectionEnd}
                    onSelectionMove={handleSelectionMoveAtY}
                />
            </ChatFrame>
        </View>
    )
}

export default React.memo(ChatItem)

const styles = StyleSheet.create({
    chatItem: {
        paddingHorizontal: 4,
        marginBottom: 4,
    },
})
