import { useEffect, useState } from 'react'
import { View } from 'react-native'
import { useReanimatedKeyboardAnimation } from 'react-native-keyboard-controller'
import Animated, { useAnimatedStyle } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { useShallow } from 'zustand/react/shallow'

import ThemedButton from '@components/buttons/ThemedButton'
import AvatarViewer from '@components/views/AvatarViewer'
import Drawer from '@components/views/Drawer'
import HeaderButton from '@components/views/HeaderButton'
import HeaderTitle from '@components/views/HeaderTitle'
import SettingsDrawer from '@components/views/SettingsDrawer'
import { Characters } from '@lib/state/Characters'
import { Chats } from '@lib/state/Chat'
import { Logger } from '@lib/state/Logger'
import { ChatImportSchema } from '@lib/utils/ChatSchema'
import { pickStringDocument } from '@lib/utils/File'
import ChatInput from '@screens/ChatScreen/ChatInput'
import ChatsDrawer from '@screens/ChatScreen/ChatsDrawer'
import ChatWindow from '@screens/ChatScreen/ChatWindow'

import ChatEditor from './ChatWindow/ChatEditor'

const ChatScreen = () => {
    const insets = useSafeAreaInsets()
    const [creatingChat, setCreatingChat] = useState(false)
    const { unloadCharacter, setCharacter, charId } = Characters.useCharacterStore(
        useShallow((state) => ({
            unloadCharacter: state.unloadCard,
            setCharacter: state.setCard,
            charId: state.id,
        }))
    )
    const userId = Characters.useUserStore(useShallow((state) => state.id))

    const { height } = useReanimatedKeyboardAnimation()
    const animatedStyle = useAnimatedStyle(() => {
        return {
            paddingBottom: -height.value - insets.bottom,
            flex: 1,
        }
    })

    const { chat, unloadChat, loadChat } = Chats.useChat()

    const { showSettings, showChats } = Drawer.useDrawerStore(
        useShallow((state) => ({
            showSettings: state.values?.[Drawer.ID.SETTINGS],
            showChats: state.values?.[Drawer.ID.CHATLIST],
        }))
    )

    useEffect(() => {
        if (chat) return
        let cancelled = false

        const recoverChat = async () => {
            // Only chat metadata is needed here; loadChat performs the full load.
            const newestChat = charId
                ? await Chats.db.query
                      .chatNewestId(charId)
                      .then((id) => (id ? Chats.db.query.chatExists(id) : undefined))
                : await Chats.db.query.chatNewest()
            if (!newestChat || cancelled) return
            if (!charId) await setCharacter(newestChat.character_id)
            if (!cancelled) await loadChat(newestChat.id)
        }

        void recoverChat().catch((error) => Logger.error(`Failed to recover chat: ${error}`))
        return () => {
            cancelled = true
        }
    }, [charId, chat, loadChat, setCharacter])

    useEffect(() => {
        return () => {
            unloadCharacter()
            unloadChat()
        }
    }, [unloadCharacter, unloadChat])

    const handleCreateChat = async () => {
        if (!charId || creatingChat) return
        setCreatingChat(true)
        try {
            const chatId = await Chats.db.mutate.createChat(charId)
            if (chatId) await loadChat(chatId)
        } catch (error) {
            Logger.errorToast(`Failed to create chat: ${error}`)
        } finally {
            setCreatingChat(false)
        }
    }

    const handleImportChat = async () => {
        if (!charId || !userId) {
            Logger.errorToast('You are somehow importing a chat without a character or user')
            return
        }
        const file = await pickStringDocument({ type: 'application/json' })
        if (!file.success) return
        const result = ChatImportSchema.safeParse(JSON.parse(file.data))
        if (!result.success) {
            Logger.errorToast('Failed to Import')
            Logger.error('Incorrect format')
            return
        }
        const chat = result.data
        chat.character_id = charId
        chat.scroll_offset = 0
        delete chat.id
        chat.messages = chat.messages.map((message) => {
            delete message.id
            message.swipes = message.swipes.map((swipe) => {
                delete swipe.id
                return swipe
            })
            message.attachments = []
            return message
        })

        if (chat.user_id) {
            const userExists = await Characters.db.query.card(chat.user_id)
            if (!userExists) {
                chat.user_id = null
            }
        }

        chat.last_modified = Date.now()
        Chats.db.mutate.cloneChat(chat)
    }

    const renderHeaderButtonRight = () => {
        return (
            !showSettings && (
                <>
                    {!showChats ? (
                        <ThemedButton
                            accessibilityLabel="Create chat"
                            buttonStyle={{
                                marginRight: 16,
                            }}
                            disabled={creatingChat}
                            iconName="plus"
                            variant={creatingChat ? 'disabled' : 'tertiary'}
                            iconSize={24}
                            onPress={handleCreateChat}
                        />
                    ) : (
                        <ThemedButton
                            accessibilityLabel="Import chat"
                            buttonStyle={{
                                marginRight: 16,
                            }}
                            iconName="upload"
                            variant="tertiary"
                            iconSize={20}
                            onPress={handleImportChat}
                        />
                    )}
                    <Drawer.Button drawerID={Drawer.ID.CHATLIST} openIcon="message" />
                </>
            )
        )
    }

    const renderHeaderButtonLeft = () => {
        return !showChats && <Drawer.Button drawerID={Drawer.ID.SETTINGS} />
    }

    return (
        <Drawer.Gesture
            config={[
                {
                    drawerID: Drawer.ID.CHATLIST,
                    openDirection: 'left',
                    closeDirection: 'right',
                },
                {
                    drawerID: Drawer.ID.SETTINGS,
                    openDirection: 'right',
                    closeDirection: 'left',
                },
            ]}>
            <View style={{ flex: 1, paddingBottom: insets.bottom + 4 }}>
                <Animated.View
                    accessibilityElementsHidden={!!showSettings || !!showChats}
                    importantForAccessibility={
                        showSettings || showChats ? 'no-hide-descendants' : 'auto'
                    }
                    style={animatedStyle}>
                    <HeaderTitle />
                    <HeaderButton
                        headerLeft={renderHeaderButtonLeft}
                        headerRight={renderHeaderButtonRight}
                    />
                    <View style={{ flex: 1 }}>
                        {chat && <ChatWindow />}
                        <ChatInput />
                        <AvatarViewer />
                        <ChatEditor />
                    </View>
                </Animated.View>

                {/**Drawer has to be outside of the KeyboardAvoidingView */}
                <SettingsDrawer />
                <ChatsDrawer />
            </View>
        </Drawer.Gesture>
    )
}

export default ChatScreen
