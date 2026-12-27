import { StyleSheet, Text, View } from 'react-native'
import { useShallow } from 'zustand/react/shallow'

import Alert from '@components/views/Alert'
import Avatar from '@components/views/Avatar'
import ContextMenu from '@components/views/ContextMenu'
import Drawer from '@components/views/Drawer'
import { Characters } from '@lib/state/Characters'
import { Theme } from '@lib/theme/ThemeManager'
import { getFriendlyTimeStamp } from '@lib/utils/Time'

type CharacterData = Awaited<ReturnType<typeof Characters.db.query.cardListQuery>>[0]

type CharacterListingProps = {
    user: CharacterData
    onSelect?: () => void
}

const UserListing: React.FC<CharacterListingProps> = ({ user, onSelect }) => {
    const styles = useStyles()
    const profileName = user.profile_name.trim() || user.name
    const setShow = Drawer.useDrawerStore((state) => state.setShow)

    const setShowDrawer = (b: boolean) => {
        setShow(Drawer.ID.USERLIST, b)
    }

    const { userId, setCard } = Characters.useUserStore(
        useShallow((state) => ({
            userId: state.id,
            setCard: state.setCard,
        }))
    )

    const handleDeleteCard = async (close: () => void) => {
        close()
        Alert.alert({
            title: 'Delete User',
            description: `Are you sure you want to delete '${profileName}'?\nThis cannot be undone.`,
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Delete User',
                    onPress: async () => {
                        await Characters.db.mutate.deleteCard(user.id)
                        await Characters.db.query.cardList('user').then(async (list) => {
                            if (list.length === 0) {
                                const defaultName = 'User'
                                const id = await Characters.db.mutate.createCard(
                                    defaultName,
                                    'user'
                                )
                                await setCard(id)
                                return
                            }
                            if (userId && list.some((item) => item.id === userId)) return
                            setCard(list[0].id)
                        })
                    },
                    type: 'warning',
                },
            ],
        })
    }

    const handleCloneCard = (close: () => void) => {
        Alert.alert({
            title: `Clone User`,
            description: `Are you sure you want to clone '${profileName}'?`,
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Clone User',
                    onPress: async () => {
                        close()
                        await Characters.db.mutate.duplicateCard(user.id)
                    },
                },
            ],
        })
    }

    return (
        <ContextMenu
            longPress
            onPress={async () => {
                await setCard(user.id)
                setShowDrawer(false)
                onSelect?.()
            }}
            placement="center"
            buttons={[
                {
                    label: 'Clone',
                    icon: 'copy',
                    onPress: handleCloneCard,
                },
                {
                    label: 'Delete',
                    icon: 'delete',
                    variant: 'warning',
                    onPress: handleDeleteCard,
                },
            ]}>
            <View
                style={
                    user.id === userId
                        ? styles.longButtonSelectedContainer
                        : styles.longButtonContainer
                }>
                <View style={styles.longButton}>
                    <View
                        style={{
                            flexDirection: 'row',
                            flex: 1,
                        }}>
                        <Avatar
                            targetImage={Characters.getImageDir(user.image_id)}
                            style={styles.avatar}
                        />
                        <View style={{ flex: 1, paddingLeft: 12, rowGap: 4 }}>
                            <View
                                style={{
                                    flexDirection: 'row',
                                    justifyContent: 'space-between',
                                    columnGap: 12,
                                }}>
                                <Text numberOfLines={1} style={styles.nametag}>
                                    {profileName}
                                </Text>
                                <Text style={styles.timestamp}>
                                    {user.last_modified && getFriendlyTimeStamp(user.last_modified)}
                                </Text>
                            </View>
                            <Text numberOfLines={1} style={styles.description}>
                                {getFirstLine(user.description)}
                            </Text>
                        </View>
                    </View>
                </View>
            </View>
        </ContextMenu>
    )
}

export default UserListing

const getFirstLine = (description?: string) => {
    return description?.trim().split(/\r?\n/)[0] || 'No description'
}

const useStyles = () => {
    const { color, spacing, borderWidth, borderRadius, fontSize } = Theme.useTheme()

    return StyleSheet.create({
        longButton: {
            flexDirection: 'row',
            alignItems: 'center',
            flex: 1,
            padding: spacing.l,
        },

        longButtonContainer: {
            borderColor: color.neutral._100,
            borderWidth: borderWidth.m,
            flexDirection: 'row',
            marginBottom: spacing.m,
            justifyContent: 'space-between',
            alignItems: 'center',
            borderRadius: spacing.m,
            flex: 1,
        },

        longButtonSelectedContainer: {
            borderColor: color.primary._500,
            borderWidth: borderWidth.m,
            flexDirection: 'row',
            marginBottom: spacing.m,
            justifyContent: 'space-between',
            alignItems: 'center',
            borderRadius: spacing.m,
            flex: 1,
        },

        avatar: {
            width: 48,
            height: 48,
            borderRadius: borderRadius.l,
            backgroundColor: color.neutral._100,
            borderWidth: borderWidth.s,
            borderColor: color.primary._300,
        },

        nametag: {
            flex: 1,
            fontSize: fontSize.l,
            fontWeight: '500',
            color: color.text._200,
        },

        description: {
            fontSize: fontSize.m,
            color: color.text._400,
        },

        timestamp: {
            fontSize: fontSize.s,
            color: color.text._400,
        },
    })
}
