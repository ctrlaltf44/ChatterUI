import { useRouter } from 'expo-router'
import { useState } from 'react'
import { useShallow } from 'zustand/react/shallow'

import Alert from '@components/views/Alert'
import ContextMenu from '@components/views/ContextMenu'
import InputSheet from '@components/views/InputSheet'
import { CharacterImportProgress, Characters } from '@lib/state/Characters'
import { Logger } from '@lib/state/Logger'

type CharacterNewMenuProps = {
    nowLoading: boolean
    setNowLoading: (b: boolean) => void
    setImportProgress: (progress: CharacterImportProgress | undefined) => void
}

const CharacterNewMenu: React.FC<CharacterNewMenuProps> = ({
    nowLoading,
    setNowLoading,
    setImportProgress,
}) => {
    const { setCurrentCard } = Characters.useCharacterStore(
        useShallow((state) => ({
            setCurrentCard: state.setCard,
            id: state.id,
        }))
    )

    const router = useRouter()
    const [showNewChar, setShowNewChar] = useState<boolean>(false)
    const [showImportURL, setShowImportURL] = useState<boolean>(false)

    const handleCreateCharacter = async (text: string) => {
        if (!text) {
            Logger.errorToast('Name Cannot Be Empty!')
            return
        }
        Characters.db.mutate.createCard(text).then(async (id) => {
            if (nowLoading) return
            setNowLoading(true)
            await setCurrentCard(id)
            setNowLoading(false)
            router.push('/characters/edit')
        })
    }

    const handleImportURL = async (text: string) => {
        if (nowLoading) return
        setNowLoading(true)
        try {
            return !!(await Characters.importCharacterFromURL(text))
        } finally {
            setNowLoading(false)
        }
    }

    const handleBulkImport = async (importer: typeof Characters.importCharacter) => {
        if (nowLoading) return
        setNowLoading(true)
        try {
            const summary = await importer(setImportProgress)
            if (!summary) return
            Alert.alert({
                title: 'Character Import Complete',
                description: [
                    `Characters: ${summary.imported} imported, ${summary.skipped} skipped, ${summary.failed} failed.`,
                    `Chats: ${summary.chatsImported} imported, ${summary.chatsSkipped} skipped, ${summary.chatsFailed} failed.`,
                    `Messages: ${summary.messagesImported} imported.`,
                ].join('\n'),
                buttons: [{ label: 'Done' }],
            })
        } finally {
            setImportProgress(undefined)
            setNowLoading(false)
        }
    }

    return (
        <>
            <InputSheet
                visible={showNewChar}
                setVisible={setShowNewChar}
                title="Create New Character"
                onConfirm={handleCreateCharacter}
                verifyText={(text) => (text.length === 0 ? 'Name cannot be empty' : '')}
                placeholder="Name..."
                autoFocus
            />

            <InputSheet
                visible={showImportURL}
                setVisible={setShowImportURL}
                title="Import Character From URL"
                description="Supports BotBooru and Chub character links, plus direct PNG or JSON card URLs."
                onConfirm={handleImportURL}
                verifyText={(text) => {
                    const trimmed = text.trim()
                    if (!trimmed) return 'URL cannot be empty'
                    try {
                        new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`)
                        return ''
                    } catch {
                        return 'Invalid URL'
                    }
                }}
                placeholder="https://botbooru.com/character/15969"
                clearOnConfirm
                autoFocus
            />

            <ContextMenu
                triggerIcon="user-add"
                buttons={[
                    {
                        label: 'Import Folder',
                        onPress: (close) => {
                            close()
                            void handleBulkImport(Characters.importCharacterDirectory)
                        },
                        icon: 'folder-open',
                    },
                    {
                        label: 'Import Files',
                        onPress: (close) => {
                            close()
                            void handleBulkImport(Characters.importCharacter)
                        },
                        icon: 'upload',
                    },
                    {
                        label: 'Import From URL',
                        onPress: (close) => {
                            setShowImportURL(true)
                            close()
                        },
                        icon: 'link',
                    },
                    {
                        label: 'Create Character',
                        onPress: (close) => {
                            setShowNewChar(true)
                            close()
                        },
                        icon: 'edit',
                    },
                    {
                        label: 'Generate Character',
                        onPress: (close) => {
                            router.push({
                                pathname: '/characters/generate',
                                params: { mode: 'new' },
                            })
                            close()
                        },
                        icon: 'user-add',
                    },
                ]}
                placement="bottom"
            />
        </>
    )
}

export default CharacterNewMenu
