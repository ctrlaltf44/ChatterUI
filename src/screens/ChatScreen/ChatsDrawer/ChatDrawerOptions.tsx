import { useRouter } from 'expo-router'
import React, { ReactNode, useCallback, useEffect, useState } from 'react'
import { Pressable, ScrollView, StyleSheet, Text, View } from 'react-native'
import { useShallow } from 'zustand/react/shallow'

import Alert from '@components/views/Alert'
import BottomSheet from '@components/views/BottomSheet'
import ContextMenu from '@components/views/ContextMenu'
import InputSheet from '@components/views/InputSheet'
import { useAsyncLiveQuery } from '@lib/hooks/AsyncLiveQuery'
import { ChatListItem } from '@lib/hooks/ChatList'
import { Characters } from '@lib/state/Characters'
import { Chats } from '@lib/state/Chat'
import { Logger } from '@lib/state/Logger'
import { Lorebooks } from '@lib/state/Lorebooks'
import { Theme } from '@lib/theme/ThemeManager'
import { saveStringToDownload } from '@lib/utils/File'

type ChatEditPopupProps = {
    item: ChatListItem
    children: ReactNode
    onPress: () => void
}

type LorebookListItem = Awaited<ReturnType<typeof Lorebooks.db.query.summaryList>>[number]
const noLorebooks: LorebookListItem[] = []

const ChatEditPopup: React.FC<ChatEditPopupProps> = ({ item, children, onPress }) => {
    const [showRename, setShowRename] = useState<boolean>(false)
    const [showLorebooks, setShowLorebooks] = useState<boolean>(false)
    const router = useRouter()

    const { charName, charId } = Characters.useCharacterStore(
        useShallow((state) => ({
            charId: state.id,
            charName: state.card?.name ?? 'Unknown',
        }))
    )

    const { userId, userName } = Characters.useUserStore(
        useShallow((state) => ({
            userId: state.id,
            userName: state.card?.name,
        }))
    )

    const { deleteChat, loadChat, chatId, unloadChat } = Chats.useChatState(
        useShallow((state) => ({
            deleteChat: state.delete,
            loadChat: state.load,
            chatId: state.data?.id,
            unloadChat: state.reset,
        }))
    )

    const handleDeleteChat = (close: () => void) => {
        Alert.alert({
            title: `Delete Chat`,
            description: `Are you sure you want to delete '${item.name}'? This cannot be undone.`,
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Delete Chat',
                    onPress: async () => {
                        await deleteChat(item.id)
                        if (charId && chatId === item.id) {
                            const returnedChatId = await Chats.db.query.chatNewestId(charId)
                            const chatId = returnedChatId
                                ? returnedChatId
                                : await Chats.db.mutate.createChat(charId)
                            chatId && (await loadChat(chatId))
                        } else if (item.id === chatId) {
                            Logger.errorToast(`Something went wrong with creating a default chat`)
                            unloadChat()
                        }
                        close()
                    },
                    type: 'warning',
                },
            ],
        })
    }

    const handleCloneChat = (close: () => void) => {
        Alert.alert({
            title: `Clone Chat`,
            description: `Are you sure you want to clone '${item.name}'?`,
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Clone Chat',
                    onPress: async () => {
                        await Chats.db.mutate.cloneChatFromId(item.id)
                        close()
                    },
                },
            ],
        })
    }

    const handleExportChat = async (close: () => void) => {
        const name = `Chatlogs-${charName}-${item.id}.json`.replaceAll(' ', '_')
        const chat = await Chats.db.query.chat(item.id)
        if (chat) {
            try {
                await saveStringToDownload(JSON.stringify(chat), name, 'utf8')
                Logger.infoToast(`File: ${name} saved to downloads!`)
            } catch (e) {
                Logger.errorToast('Failed to export chat')
                Logger.error(`${e}`)
            }
        } else {
            Logger.errorToast('Chat is undefined')
        }
        close()
    }

    const handleOpenSummaries = async (close: () => void) => {
        close()
        if (chatId !== item.id) await loadChat(item.id)
        router.push('/summaries')
    }

    const handleLinkUser = async (close: () => void) => {
        if (userId === item.user_id) {
            Logger.warnToast('This User Is Already Set')
            close()
            return
        }
        if (!userId) {
            Logger.errorToast('No Current User')
            close()
            return
        }
        await Chats.db.mutate.updateUser(item.id, userId)
        Logger.infoToast(`Linked to User: ${userName}`)
        close()
    }

    return (
        <>
            <InputSheet
                title="Rename Chat"
                visible={showRename}
                setVisible={setShowRename}
                onConfirm={async (text) => {
                    await Chats.db.mutate.renameChat(item.id, text)
                }}
                verifyText={(text) => (text.length === 0 ? 'Name cannot be empty' : '')}
                defaultValue={item.name}
            />
            {showLorebooks && (
                <ChatLorebooks key={item.id} item={item} setVisible={setShowLorebooks} />
            )}
            <ContextMenu
                placement="right"
                longPress
                onPress={onPress}
                buttons={[
                    {
                        label: 'Rename',
                        icon: 'edit',
                        onPress: (close) => {
                            setShowRename(true)
                            close()
                        },
                    },
                    {
                        label: 'Delete',
                        icon: 'delete',
                        variant: 'warning',
                        onPress: handleDeleteChat,
                    },
                    {
                        label: 'Summaries',
                        icon: 'file-text',
                        onPress: handleOpenSummaries,
                    },
                    {
                        label: 'More',
                        submenu: [
                            {
                                label: 'Export',
                                icon: 'download',
                                onPress: handleExportChat,
                            },
                            {
                                label: 'Clone',
                                icon: 'copy',
                                onPress: handleCloneChat,
                            },
                            {
                                label: 'Link User',
                                icon: 'user',
                                onPress: handleLinkUser,
                            },
                            {
                                label: 'Manage Lorebooks',
                                icon: 'book',
                                onPress: (close) => {
                                    setShowLorebooks(true)
                                    close()
                                },
                            },
                        ],
                    },
                ]}>
                {children}
            </ContextMenu>
        </>
    )
}

const ChatLorebooks = ({
    item,
    setVisible,
}: {
    item: ChatListItem
    setVisible: (visible: boolean) => void
}) => {
    const styles = useStyles()
    const [linkedLorebookIds, setLinkedLorebookIds] = useState<number[]>([])
    const [busyLorebookIds, setBusyLorebookIds] = useState<number[]>([])
    const { data: lorebooks } = useAsyncLiveQuery(
        'lorebooks:summary',
        Lorebooks.db.query.summaryList,
        ['lorebooks', 'lorebook_entries', 'character_lorebooks', 'characters'],
        noLorebooks
    )

    const isLorebookLinked = (lorebook: LorebookListItem) => {
        return linkedLorebookIds.includes(lorebook.id)
    }

    const linkedLorebooks = lorebooks.filter(isLorebookLinked)
    const availableLorebooks = lorebooks.filter((lorebook) => !isLorebookLinked(lorebook))

    const refreshLinkedLorebooks = useCallback(async () => {
        const ids = await Lorebooks.db.query.chatLinkedIds(item.id)
        setLinkedLorebookIds(ids)
    }, [item.id])

    useEffect(() => {
        refreshLinkedLorebooks()
    }, [refreshLinkedLorebooks])

    const handleLinkLorebook = async (lorebook: LorebookListItem) => {
        if (linkedLorebookIds.includes(lorebook.id) || busyLorebookIds.includes(lorebook.id)) return
        setBusyLorebookIds((ids) => [...ids, lorebook.id])
        try {
            await Lorebooks.db.mutate.linkToChat({
                chatId: item.id,
                lorebookId: lorebook.id,
            })
            await refreshLinkedLorebooks()
            Logger.infoToast(`Linked '${lorebook.name}'`)
        } catch (e) {
            Logger.errorToast(`Failed to link '${lorebook.name}'`)
            Logger.error(`${e}`)
        } finally {
            setBusyLorebookIds((ids) => ids.filter((id) => id !== lorebook.id))
        }
    }

    const handleUnlinkLorebook = async (lorebook: LorebookListItem) => {
        if (busyLorebookIds.includes(lorebook.id)) return
        setBusyLorebookIds((ids) => [...ids, lorebook.id])
        try {
            await Lorebooks.db.mutate.unlinkFromChat({
                chatId: item.id,
                lorebookId: lorebook.id,
            })
            await refreshLinkedLorebooks()
            Logger.infoToast(`Unlinked '${lorebook.name}'`)
        } catch (e) {
            Logger.errorToast(`Failed to unlink '${lorebook.name}'`)
            Logger.error(`${e}`)
        } finally {
            setBusyLorebookIds((ids) => ids.filter((id) => id !== lorebook.id))
        }
    }

    return (
        <BottomSheet visible setVisible={setVisible}>
            <Text style={styles.sheetTitle}>Manage Lorebooks</Text>
            <Text style={styles.sheetSubtitle}>{item.name}</Text>

            <ScrollView
                accessibilityRole="list"
                contentContainerStyle={styles.lorebookList}
                style={styles.lorebookScroll}
                showsVerticalScrollIndicator>
                <Text accessibilityRole="header" style={styles.sectionTitle}>
                    Connected
                </Text>
                {linkedLorebooks.length > 0 ? (
                    <View style={styles.sectionList}>
                        {linkedLorebooks.map((lorebook) => {
                            const busy = busyLorebookIds.includes(lorebook.id)
                            return (
                                <Pressable
                                    accessibilityHint="Removes this lorebook from the chat"
                                    accessibilityLabel={`Remove ${lorebook.name}`}
                                    accessibilityRole="button"
                                    accessibilityState={{
                                        busy: busy,
                                        disabled: busy,
                                        selected: true,
                                    }}
                                    disabled={busy}
                                    key={lorebook.id}
                                    style={styles.listItem}
                                    onPress={() => handleUnlinkLorebook(lorebook)}>
                                    <View style={{ flex: 1 }}>
                                        <Text numberOfLines={1} style={styles.listItemTitle}>
                                            {lorebook.name}
                                        </Text>
                                        <Text style={styles.listItemMeta}>
                                            {lorebook.entryCount}{' '}
                                            {lorebook.entryCount === 1 ? 'entry' : 'entries'}
                                        </Text>
                                    </View>
                                    <Text style={styles.unlinkText}>
                                        {busy ? 'Removing…' : 'Remove'}
                                    </Text>
                                </Pressable>
                            )
                        })}
                    </View>
                ) : (
                    <Text style={styles.emptyText}>No lorebooks connected to this chat.</Text>
                )}

                <Text accessibilityRole="header" style={styles.sectionTitle}>
                    Available
                </Text>
                {availableLorebooks.length > 0 ? (
                    <View style={styles.sectionList}>
                        {availableLorebooks.map((lorebook) => {
                            const busy = busyLorebookIds.includes(lorebook.id)
                            return (
                                <Pressable
                                    accessibilityHint="Connects this lorebook to the chat"
                                    accessibilityLabel={`Add ${lorebook.name}`}
                                    accessibilityRole="button"
                                    accessibilityState={{
                                        busy: busy,
                                        disabled: busy,
                                        selected: false,
                                    }}
                                    disabled={busy}
                                    key={lorebook.id}
                                    style={styles.listItem}
                                    onPress={() => handleLinkLorebook(lorebook)}>
                                    <View style={{ flex: 1 }}>
                                        <Text numberOfLines={1} style={styles.listItemTitle}>
                                            {lorebook.name}
                                        </Text>
                                        <Text style={styles.listItemMeta}>
                                            {lorebook.entryCount}{' '}
                                            {lorebook.entryCount === 1 ? 'entry' : 'entries'}
                                        </Text>
                                    </View>
                                    <Text style={styles.linkText}>{busy ? 'Adding…' : 'Add'}</Text>
                                </Pressable>
                            )
                        })}
                    </View>
                ) : (
                    <Text style={styles.emptyText}>No more lorebooks available.</Text>
                )}
            </ScrollView>
        </BottomSheet>
    )
}

export default ChatEditPopup

const useStyles = () => {
    const { color, spacing, borderRadius } = Theme.useTheme()
    return StyleSheet.create({
        sheetTitle: {
            color: color.text._100,
            fontSize: 20,
            fontWeight: '500',
        },
        sheetSubtitle: {
            color: color.text._500,
            marginTop: spacing.s,
            marginBottom: spacing.xl,
        },
        sectionTitle: {
            color: color.text._300,
            marginTop: spacing.l,
            marginBottom: spacing.m,
        },
        lorebookScroll: {
            flexShrink: 1,
        },
        lorebookList: {
            paddingBottom: spacing.l,
        },
        sectionList: {
            rowGap: spacing.s,
        },
        listItem: {
            flexDirection: 'row',
            alignItems: 'center',
            borderColor: color.neutral._300,
            borderWidth: 1,
            borderRadius: borderRadius.m,
            padding: spacing.l,
            columnGap: spacing.l,
        },
        listItemTitle: {
            color: color.text._100,
        },
        listItemMeta: {
            color: color.text._500,
            marginTop: spacing.xs,
        },
        linkText: {
            color: color.primary._400,
        },
        unlinkText: {
            color: color.error._400,
        },
        emptyText: {
            color: color.text._500,
            fontStyle: 'italic',
            marginBottom: spacing.m,
        },
    })
}
