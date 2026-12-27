import { useRouter } from 'expo-router'
import React from 'react'
import { View } from 'react-native'
import { useMMKVBoolean } from 'react-native-mmkv'
import { useShallow } from 'zustand/react/shallow'

import ThemedButton from '@components/buttons/ThemedButton'
import ThemedSwitch from '@components/input/ThemedSwitch'
import SectionTitle from '@components/text/SectionTitle'
import Alert from '@components/views/Alert'
import { AppSettings } from '@lib/constants/GlobalValues'
import { useBackgroundStore } from '@lib/state/BackgroundImage'

const StyleSettings = () => {
    const router = useRouter()
    const [alternate, setAlternate] = useMMKVBoolean(AppSettings.AlternatingChatMode)
    const [wide, setWide] = useMMKVBoolean(AppSettings.WideChatMode)

    const { chatBackground, importBackground, deleteBackground } = useBackgroundStore(
        useShallow((state) => ({
            chatBackground: state.image,
            importBackground: state.importImage,
            deleteBackground: state.removeImage,
        }))
    )

    return (
        <View style={{ rowGap: 8 }}>
            <SectionTitle>Appearance</SectionTitle>

            <ThemedButton
                label="Change Theme"
                variant="secondary"
                onPress={() => router.push('/settings/colors')}
            />
            <ThemedButton
                label="Chat Style"
                variant="secondary"
                onPress={() => router.push('/settings/chat-style')}
            />
            <ThemedButton
                label={chatBackground ? 'Replace Chat Background' : 'Import Chat Background'}
                variant="secondary"
                onPress={importBackground}
            />
            {chatBackground && (
                <ThemedButton
                    label="Delete Chat Background"
                    variant="critical"
                    onPress={() =>
                        Alert.alert({
                            title: 'Delete Background',
                            description:
                                'Are you sure you want to delete this background? This cannot be undone!',
                            buttons: [
                                { label: 'Cancel' },
                                {
                                    label: 'Delete Background',
                                    type: 'warning',
                                    onPress: deleteBackground,
                                },
                            ],
                        })
                    }
                />
            )}
            <ThemedSwitch
                label="Wide Chat"
                value={wide}
                onChangeValue={setWide}
                description="Removes whitespace for wider chat"
            />
            <ThemedSwitch
                label="Alternate User and Character Positions"
                value={alternate}
                onChangeValue={setAlternate}
                description="Left align character chats and right aligns user chats"
            />
        </View>
    )
}

export default StyleSettings
