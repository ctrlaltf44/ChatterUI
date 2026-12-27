import { usePathname, useRouter } from 'expo-router'
import { ReactNode } from 'react'
import { View } from 'react-native'

import Alert from '@components/views/Alert'
import ContextMenu from '@components/views/ContextMenu'
import { CharInfo, Characters } from '@lib/state/Characters'
import { Chats } from '@lib/state/Chat'
import { Logger } from '@lib/state/Logger'

type CharacterEditPopupProps = {
    character: CharInfo
    nowLoading: boolean
    setNowLoading: (b: boolean) => void
    children: ReactNode
}

const CharacterEditPopup: React.FC<CharacterEditPopupProps> = ({
    character,
    setNowLoading,
    nowLoading,
    children,
}) => {
    const path = usePathname()
    const router = useRouter()

    const { loadChat } = Chats.useChat()

    const setCurrentCharacter = async () => {
        if (nowLoading || path === '/chat' || !character.id) return
        try {
            setNowLoading(true)
            await setCurrentCard(character.id)
            let chatId = character.latestChat
            if (!chatId) {
                chatId = await Chats.db.mutate.createChat(character.id)
            }
            if (!chatId) {
                Logger.errorToast('Chat creation backup has failed! Please report.')
                return
            }
            await loadChat(chatId)
            setNowLoading(false)
            router.push('/chat')
        } catch (error) {
            Logger.errorToast(`Couldn't load character: ${error}`)
            setNowLoading(false)
        }
    }

    const setCurrentCard = Characters.useCharacterStore((state) => state.setCard)

    const deleteCard = (close: () => void) => {
        close()
        Alert.alert({
            title: 'Delete Character',
            description: `Are you sure you want to delete '${character.name}'?\nThis cannot be undone.`,
            buttons: [
                {
                    label: 'Cancel',
                },
                {
                    label: 'Delete Character',
                    onPress: async () => {
                        try {
                            await Characters.db.mutate.deleteCard(character.id)
                            Logger.infoToast(`Deleted character: ${character.name}`)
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

    const cloneCard = (close: () => void) => {
        close()
        Alert.alert({
            title: 'Clone Character',
            description: `Are you sure you want to clone '${character.name}'?`,
            buttons: [
                {
                    label: 'Cancel',
                },
                {
                    label: 'Clone Character',
                    onPress: async () => {
                        setNowLoading(true)
                        try {
                            await Characters.db.mutate.duplicateCard(character.id)
                            Logger.infoToast(`Cloned character: ${character.name}`)
                        } catch (error) {
                            Logger.errorToast('Failed to clone character')
                            Logger.error(`Character clone failed: ${error}`)
                        } finally {
                            setNowLoading(false)
                        }
                    },
                },
            ],
        })
    }

    const editCharacter = async (close: () => void) => {
        if (nowLoading) return
        setNowLoading(true)
        await setCurrentCard(character.id)
        setNowLoading(false)
        close()
        router.push('/characters/edit')
    }

    const forkCharacter = (close: () => void) => {
        close()
        router.push({
            pathname: '/characters/generate',
            params: { mode: 'fork', characterId: String(character.id) },
        })
    }

    const aiEditCharacter = (close: () => void) => {
        close()
        router.push({
            pathname: '/characters/generate',
            params: { mode: 'edit', characterId: String(character.id) },
        })
    }

    return (
        <ContextMenu
            disabled={nowLoading || path !== '/'}
            onPress={setCurrentCharacter}
            longPress
            delayLongPress={300}
            buttons={[
                { label: 'Edit', icon: 'edit', onPress: editCharacter },
                { label: 'AI Fork', icon: 'fork', onPress: forkCharacter },
                { label: 'Clone', icon: 'copy', onPress: cloneCard },
                { label: 'Delete', icon: 'delete', onPress: deleteCard, variant: 'warning' },
                { label: 'AI Edit Existing', icon: 'form', onPress: aiEditCharacter },
            ]}
            placement="center">
            <View pointerEvents="none">{children}</View>
        </ContextMenu>
    )
}

export default CharacterEditPopup
