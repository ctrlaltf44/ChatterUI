import { Ionicons } from '@expo/vector-icons'
import { useRouter } from 'expo-router'
import { StyleSheet } from 'react-native'

import Alert from '@components/views/Alert'
import ContextMenu from '@components/views/ContextMenu'
import Drawer from '@components/views/Drawer'
import { generateImpersonation } from '@lib/engine/Inference'
import { Characters } from '@lib/state/Characters'
import { Chats } from '@lib/state/Chat'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'

const ChatOptions = () => {
    const router = useRouter()
    const styles = useStyles()

    const setShow = Drawer.useDrawerStore((state) => state.setShow)
    const personaId = Characters.useUserStore((state) => state.id)
    const personaName = Characters.useUserStore((state) => state.card?.name)
    const chat = Chats.useChatState((state) => state.data)

    const setShowChat = (b: boolean) => {
        setShow(Drawer.ID.CHATLIST, b)
    }

    return (
        <ContextMenu
            triggerAccessibilityLabel="Chat options"
            buttons={[
                {
                    onPress: (close) => {
                        close()
                        router.back()
                    },
                    label: 'Main Menu',
                    icon: 'backward',
                },
                {
                    onPress: (close) => {
                        close()
                        router.push('/characters/edit')
                    },
                    label: 'Edit Character',
                    icon: 'edit',
                },
                {
                    onPress: (close) => {
                        close()
                        generateImpersonation()
                    },
                    label: 'Impersonate',
                    icon: 'user',
                },
                {
                    onPress: (close) => {
                        close()
                        if (!personaId || !personaName || !chat) return
                        const userMessageCount = chat.messages.filter(
                            (message) => message.is_user
                        ).length
                        Alert.alert({
                            title: 'Apply Current Persona',
                            description: `Rename ${userMessageCount} existing user message${userMessageCount === 1 ? '' : 's'} to "${personaName}" and use this persona for future messages in this chat?`,
                            buttons: [
                                { label: 'Cancel' },
                                {
                                    label: 'Apply Persona',
                                    onPress: async () => {
                                        try {
                                            const applied = await Chats.useChatState
                                                .getState()
                                                .applyCurrentPersona(personaId, personaName)
                                            if (!applied) {
                                                Logger.errorToast('Could not apply persona to chat')
                                                return
                                            }
                                            Logger.infoToast('Current persona applied to chat')
                                        } catch (error) {
                                            Logger.errorToast('Could not apply persona to chat')
                                            Logger.error('Apply chat persona failed: ' + error)
                                        }
                                    },
                                },
                            ],
                        })
                    },
                    label: 'Apply Current Persona',
                    icon: 'idcard',
                    disabled: !personaId || !personaName || !chat,
                },
                {
                    onPress: (close) => {
                        setShowChat(true)
                        close()
                    },
                    label: 'Chat History',
                    icon: 'paper-clip',
                },
                {
                    onPress: (close) => {
                        close()
                        router.push('/notes')
                    },
                    label: 'Author Notes',
                    icon: 'form',
                },
                {
                    onPress: (close) => {
                        close()
                        router.push('/summaries')
                    },
                    label: 'Summaries',
                    icon: 'file-text',
                },
            ]}
            placement="top">
            <Ionicons name="caret-up" style={styles.optionsButton} size={24} />
        </ContextMenu>
    )
}

export default ChatOptions

const useStyles = () => {
    const { color } = Theme.useTheme()

    return StyleSheet.create({
        optionsButton: {
            color: color.text._500,
            padding: 4,
            backgroundColor: color.neutral._200,
            borderRadius: 16,
        },
    })
}
