import { ImageBackground } from 'expo-image'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { FlatList, Keyboard, NativeScrollEvent, NativeSyntheticEvent, View } from 'react-native'
import { useMMKVBoolean } from 'react-native-mmkv'
import Animated, { FadeIn, FadeOut, LinearTransition } from 'react-native-reanimated'
import { useShallow } from 'zustand/react/shallow'

import ThemedButton from '@components/buttons/ThemedButton'
import TText from '@components/text/TText'
import Alert from '@components/views/Alert'
import { AppSettings } from '@lib/constants/GlobalValues'
import { useAsyncLiveQuery } from '@lib/hooks/AsyncLiveQuery'
import { useDebounce } from '@lib/hooks/Debounce'
import { useBackgroundStore } from '@lib/state/BackgroundImage'
import { Characters } from '@lib/state/Characters'
import { Chats } from '@lib/state/Chat'
import { useChatSelectionStore } from '@lib/state/components/ChatSelection'
import { Theme } from '@lib/theme/ThemeManager'
import { AppDirectory } from '@lib/utils/File'

import { useInputHeightStore } from '../ChatInput'
import ChatFooter from './ChatFooter'
import ChatHeaderGradient from './ChatHeaderGradient'
import ChatItem from './ChatItem'
import SummaryNotice from './SummaryNotice'

type ListItem = {
    index: number
    key: string
    isLastMessage: boolean
    isGreeting: boolean
}

const INITIAL_RENDERED_MESSAGES = 80
const MESSAGE_RENDER_INCREMENT = 80
const SELECTION_SCROLL_EDGE = 72
const SELECTION_SCROLL_STEP = 24
const SELECTION_MEASURE_INTERVAL = 100

type ItemMeasurement = {
    y: number
    height: number
}

const ChatSelectionToolbar = () => {
    const { color, spacing, borderRadius } = Theme.useTheme()
    const { deleteEntries } = Chats.useEntry()
    const { selectedIndices, clearSelection } = useChatSelectionStore(
        useShallow((state) => ({
            selectedIndices: state.selectedIndices,
            clearSelection: state.clear,
        }))
    )
    const selectedCount = selectedIndices.length

    const handleDelete = () => {
        if (selectedCount === 0) return
        Alert.alert({
            title: 'Delete Messages',
            description: `Delete ${selectedCount} selected ${selectedCount === 1 ? 'message' : 'messages'}? This cannot be undone.`,
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Delete',
                    type: 'warning',
                    onPress: async () => {
                        await deleteEntries(selectedIndices)
                        clearSelection()
                    },
                },
            ],
        })
    }

    return (
        <View
            style={{
                marginHorizontal: 8,
                marginTop: 8,
                marginBottom: 4,
                paddingVertical: spacing.sm,
                paddingHorizontal: spacing.m,
                borderRadius: borderRadius.m,
                borderWidth: 1,
                borderColor: color.primary._500,
                backgroundColor: color.neutral._100 + 'ee',
                flexDirection: 'row',
                alignItems: 'center',
                columnGap: 8,
            }}>
            <View style={{ flex: 1 }}>
                <TText color="700" style={{ fontSize: 12 }}>
                    Selection Mode
                </TText>
                <TText style={{ fontSize: 14 }}>{selectedCount} selected</TText>
            </View>
            <ThemedButton
                label="Cancel"
                variant="secondary"
                onPress={clearSelection}
                buttonStyle={{ paddingVertical: spacing.sm, paddingHorizontal: spacing.m }}
            />
            <ThemedButton
                label="Delete"
                variant={selectedCount > 0 ? 'critical' : 'disabled'}
                onPress={handleDelete}
                buttonStyle={{ paddingVertical: spacing.sm, paddingHorizontal: spacing.m }}
            />
        </View>
    )
}

const ChatWindow = () => {
    const { chat } = Chats.useChat()
    const charId = Characters.useCharacterStore((state) => state.card?.id)
    const [saveScroll] = useMMKVBoolean(AppSettings.SaveScrollPosition)
    const [autoScroll] = useMMKVBoolean(AppSettings.AutoScroll)
    const chatInputHeight = useInputHeightStore(useShallow((state) => state.height))
    const { data: backgroundImage } = useAsyncLiveQuery(
        `character:background:${charId ?? -1}`,
        () => Characters.db.query.backgroundImage(charId ?? -1),
        ['characters'],
        undefined
    )
    const { cause: scrollCause, index: scrollIndex } = chat?.autoScroll ?? {}
    const flatlistRef = useRef<FlatList | null>(null)
    const listViewportRef = useRef<View>(null)
    const itemMeasurementsRef = useRef(new Map<number, ItemMeasurement>())
    const itemMeasureFnsRef = useRef(new Map<number, () => void>())
    const listBoundsRef = useRef({ y: 0, height: 0 })
    const scrollOffsetRef = useRef(0)
    const autoScrollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)
    const autoScrollDirectionRef = useRef(0)
    const lastSelectionYRef = useRef<number | undefined>(undefined)
    const lastMeasurementRef = useRef(0)
    const [visibleCount, setVisibleCount] = useState(INITIAL_RENDERED_MESSAGES)
    const { selectionActive, clearSelection, selectItem } = useChatSelectionStore(
        useShallow((state) => ({
            selectionActive: state.active,
            clearSelection: state.clear,
            selectItem: state.select,
        }))
    )
    const updateScrollPosition = useDebounce((position: number, chatId: number) => {
        if (chatId) {
            Chats.db.mutate.updateScrollOffset(chatId, position)
        }
    }, 200)

    const image = useBackgroundStore((state) => state.image)

    const measureListViewport = useCallback(() => {
        listViewportRef.current?.measureInWindow((_x, y, _width, height) => {
            listBoundsRef.current = { y, height }
        })
    }, [])

    const measureVisibleItems = useCallback((force = false) => {
        const now = Date.now()
        if (!force && now - lastMeasurementRef.current < SELECTION_MEASURE_INTERVAL) return
        lastMeasurementRef.current = now
        itemMeasureFnsRef.current.forEach((measure) => measure())
    }, [])

    const stopAutoScroll = useCallback(() => {
        if (autoScrollTimerRef.current) {
            clearInterval(autoScrollTimerRef.current)
            autoScrollTimerRef.current = null
        }
        autoScrollDirectionRef.current = 0
    }, [])

    const selectItemAtY = useCallback(
        (pageY: number) => {
            for (const [index, layout] of itemMeasurementsRef.current) {
                if (pageY >= layout.y && pageY <= layout.y + layout.height) {
                    selectItem(index)
                    return
                }
            }
        },
        [selectItem]
    )

    const startAutoScroll = useCallback(
        (direction: number) => {
            if (autoScrollDirectionRef.current === direction && autoScrollTimerRef.current) return
            stopAutoScroll()
            autoScrollDirectionRef.current = direction
            autoScrollTimerRef.current = setInterval(() => {
                const nextOffset = Math.max(
                    0,
                    scrollOffsetRef.current + direction * SELECTION_SCROLL_STEP
                )
                scrollOffsetRef.current = nextOffset
                flatlistRef.current?.scrollToOffset({ offset: nextOffset, animated: false })
                measureListViewport()
                measureVisibleItems()
                if (lastSelectionYRef.current !== undefined)
                    selectItemAtY(lastSelectionYRef.current)
            }, 40)
        },
        [measureListViewport, measureVisibleItems, selectItemAtY, stopAutoScroll]
    )

    const updateSelectionAutoScroll = useCallback(
        (pageY: number) => {
            const { y, height } = listBoundsRef.current
            if (height <= 0) return
            const localY = pageY - y
            if (localY < SELECTION_SCROLL_EDGE) {
                startAutoScroll(1)
                return
            }
            if (localY > height - SELECTION_SCROLL_EDGE) {
                startAutoScroll(-1)
                return
            }
            stopAutoScroll()
        },
        [startAutoScroll, stopAutoScroll]
    )

    const handleSelectionMove = useCallback(
        (pageY: number) => {
            if (!selectionActive) return
            lastSelectionYRef.current = pageY
            measureVisibleItems()
            selectItemAtY(pageY)
            updateSelectionAutoScroll(pageY)
        },
        [measureVisibleItems, selectItemAtY, selectionActive, updateSelectionAutoScroll]
    )

    const handleRegisterMeasure = useCallback((index: number, measure?: () => void) => {
        if (measure) {
            itemMeasureFnsRef.current.set(index, measure)
            return
        }
        itemMeasureFnsRef.current.delete(index)
        itemMeasurementsRef.current.delete(index)
    }, [])

    const handleItemMeasured = useCallback((index: number, layout: ItemMeasurement) => {
        itemMeasurementsRef.current.set(index, layout)
    }, [])

    const handleScroll = useCallback(
        (event: NativeSyntheticEvent<NativeScrollEvent>) => {
            scrollOffsetRef.current = event.nativeEvent.contentOffset.y
            if (selectionActive) {
                measureListViewport()
                measureVisibleItems()
            }
        },
        [measureListViewport, measureVisibleItems, selectionActive]
    )

    const messages = useMemo(() => chat?.messages ?? [], [chat?.messages])
    const visibleStartIndex = Math.max(0, messages.length - visibleCount)
    const list: ListItem[] = useMemo(
        () =>
            messages
                .slice(visibleStartIndex)
                .map((item, index) => ({
                    index: visibleStartIndex + index,
                    key: item.id.toString(),
                    isGreeting: visibleStartIndex + index === 0,
                    isLastMessage: visibleStartIndex + index === messages.length - 1,
                }))
                .reverse(),
        [messages, visibleStartIndex]
    )

    useEffect(() => {
        setVisibleCount(INITIAL_RENDERED_MESSAGES)
        clearSelection()
        stopAutoScroll()
    }, [chat?.id, clearSelection, stopAutoScroll])

    useEffect(() => {
        if (selectionActive) {
            measureListViewport()
            measureVisibleItems(true)
        } else {
            stopAutoScroll()
        }
        return stopAutoScroll
    }, [measureListViewport, measureVisibleItems, selectionActive, stopAutoScroll])

    useEffect(() => {
        if (!scrollCause || scrollIndex === undefined) return
        const isSave = scrollCause === 'saveScroll'
        if (!saveScroll && isSave) return
        const offset = Math.max(0, scrollIndex + (isSave ? 1 : 0))
        const requiredVisibleCount = Math.min(
            messages.length,
            Math.max(INITIAL_RENDERED_MESSAGES, offset + MESSAGE_RENDER_INCREMENT)
        )
        if (requiredVisibleCount > visibleCount) {
            setVisibleCount(requiredVisibleCount)
            return
        }

        if (offset > 2)
            flatlistRef.current?.scrollToIndex({
                index: offset,
                animated: scrollCause === 'search',
                viewOffset: 32,
            })
    }, [messages.length, scrollCause, scrollIndex, saveScroll, visibleCount])

    const renderItems = useCallback(
        ({ item }: { item: ListItem }) => (
            <ChatItem
                index={item.index}
                isLastMessage={item.isLastMessage}
                isGreeting={item.isGreeting}
                onItemMeasured={handleItemMeasured}
                onRegisterMeasure={handleRegisterMeasure}
                onSelectionEnd={stopAutoScroll}
                onSelectionMove={handleSelectionMove}
            />
        ),
        [handleItemMeasured, handleRegisterMeasure, handleSelectionMove, stopAutoScroll]
    )

    return (
        <ImageBackground
            cachePolicy="none"
            style={{ flex: 1 }}
            source={{
                uri: backgroundImage
                    ? Characters.getImageDir(backgroundImage)
                    : image
                      ? AppDirectory.Assets + image
                      : '',
            }}>
            {selectionActive && <ChatSelectionToolbar />}
            {!selectionActive && chat?.id !== undefined && <SummaryNotice chatId={chat.id} />}
            <View ref={listViewportRef} onLayout={measureListViewport} style={{ flex: 1 }}>
                <FlatList
                    CellRendererComponent={(props: any) => (
                        <Animated.View
                            {...props}
                            layout={LinearTransition.duration(250)
                                .springify()
                                .mass(0.3)
                                .damping(20)
                                .stiffness(300)}
                            exiting={FadeOut.duration(150)}
                            entering={FadeIn.duration(150).delay(100)}
                        />
                    )}
                    ref={flatlistRef}
                    maintainVisibleContentPosition={
                        autoScroll ? null : { minIndexForVisible: 1, autoscrollToTopThreshold: 50 }
                    }
                    keyboardDismissMode="on-drag"
                    keyboardShouldPersistTaps="handled"
                    onTouchStart={() => Keyboard.dismiss()}
                    inverted
                    data={list}
                    initialNumToRender={24}
                    maxToRenderPerBatch={16}
                    windowSize={7}
                    removeClippedSubviews={!selectionActive}
                    keyExtractor={(item) => item.key}
                    renderItem={renderItems}
                    onEndReached={() => {
                        setVisibleCount((count) =>
                            Math.min(messages.length, count + MESSAGE_RENDER_INCREMENT)
                        )
                    }}
                    onEndReachedThreshold={0.3}
                    scrollEventThrottle={16}
                    onScroll={handleScroll}
                    onViewableItemsChanged={(item) => {
                        const visibleItem = item.viewableItems?.at(0)?.item as ListItem | undefined
                        const index =
                            visibleItem !== undefined ? messages.length - visibleItem.index - 1 : 0

                        if (index && chat?.id)
                            updateScrollPosition(
                                index - (item.viewableItems.length === 1 ? 1 : 0),
                                chat.id
                            )
                    }}
                    onScrollToIndexFailed={(error) => {
                        flatlistRef.current?.scrollToOffset({
                            offset: error.averageItemLength * error.index,
                            animated: true,
                        })
                        const retryTimer = setTimeout(() => {
                            if (list.length !== 0 && flatlistRef.current !== null) {
                                flatlistRef.current.scrollToIndex({
                                    index: error.index,
                                    animated: true,
                                    viewOffset: 32,
                                })
                            }
                            clearTimeout(retryTimer)
                        }, 100)
                    }}
                    contentContainerStyle={{
                        paddingTop: chatInputHeight,
                        paddingBottom: 32,
                        rowGap: 8,
                    }}
                    ListFooterComponent={() => <ChatFooter />}
                />
            </View>

            <ChatHeaderGradient />
        </ImageBackground>
    )
}

export default ChatWindow
