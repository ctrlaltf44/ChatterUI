import { FlashList } from '@shopify/flash-list'
import React, { useState } from 'react'
import { Text, View } from 'react-native'
import { useShallow } from 'zustand/react/shallow'

import ThemedButton from '@components/buttons/ThemedButton'
import InputSheet from '@components/views/InputSheet'
import { useAsyncLiveQuery } from '@lib/hooks/AsyncLiveQuery'
import { Characters } from '@lib/state/Characters'
import { Theme } from '@lib/theme/ThemeManager'

import UserListing from './UserListing'

const noUsers: Awaited<ReturnType<typeof Characters.db.query.cardListQuery>> = []

type UserListProps = {
    onSelectUser?: () => void
}

const UserList: React.FC<UserListProps> = ({ onSelectUser }) => {
    const { color, spacing, fontSize } = Theme.useTheme()

    const { data } = useAsyncLiveQuery(
        'users:list',
        () => Characters.db.query.cardListQuery('user'),
        ['characters', 'character_tags', 'tags', 'chats', 'chat_entries', 'chat_swipes'],
        noUsers
    )

    const [showNewUser, setShowNewUser] = useState(false)
    const { setCard, id } = Characters.useUserStore(
        useShallow((state) => ({
            setCard: state.setCard,
            id: state.id,
        }))
    )

    const currentIndex = data.findIndex((item) => item.id === id)

    return (
        <View
            style={{
                flex: 1,
                paddingHorizontal: spacing.xl,
                paddingBottom: spacing.xl,
            }}>
            <InputSheet
                visible={showNewUser}
                setVisible={setShowNewUser}
                title="Create New user"
                autoFocus
                onConfirm={async (text) => {
                    const id = await Characters.db.mutate.createCard(text, 'user')
                    await setCard(id)
                }}
            />
            <View
                style={{
                    marginBottom: spacing.l,
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                }}>
                <Text
                    style={{
                        fontSize: fontSize.l,
                        color: color.text._300,
                    }}>
                    User Profiles ({data.length})
                </Text>
            </View>
            <View style={{ flex: 1 }}>
                <FlashList
                    data={data}
                    showsVerticalScrollIndicator={false}
                    contentContainerStyle={{
                        paddingBottom: spacing.xl,
                    }}
                    keyExtractor={(item) => item.id.toString()}
                    renderItem={({ item }) => <UserListing user={item} onSelect={onSelectUser} />}
                    initialScrollIndex={Math.max(currentIndex, 0)}
                />
                <ThemedButton
                    label="New User"
                    buttonStyle={{ marginTop: spacing.m }}
                    onPress={() => setShowNewUser(true)}
                />
            </View>
        </View>
    )
}

export default UserList
