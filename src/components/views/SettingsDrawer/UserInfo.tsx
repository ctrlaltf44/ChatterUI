import { useRouter } from 'expo-router'
import { Text, TouchableOpacity } from 'react-native'
import { useShallow } from 'zustand/react/shallow'

import Avatar from '@components/views/Avatar'
import { Characters } from '@lib/state/Characters'
import { Theme } from '@lib/theme/ThemeManager'

const UserInfo = () => {
    const router = useRouter()
    const { color, spacing, borderWidth, fontSize, borderRadius } = Theme.useTheme()
    const { profileName, imageID } = Characters.useUserStore(
        useShallow((state) => ({
            profileName: state.card?.profile_name || state.card?.name,
            imageID: state.card?.image_id ?? 0,
        }))
    )
    return (
        <TouchableOpacity
            onPress={() => {
                router.push('/users')
            }}
            style={{
                alignItems: 'center',
                flexDirection: 'row',
                columnGap: spacing.l,
                paddingLeft: spacing.xl,
                paddingRight: spacing.l,
                paddingBottom: spacing.l,
                paddingTop: spacing.xl2,
            }}>
            <Avatar
                targetImage={Characters.getImageDir(imageID)}
                style={{
                    width: 56,
                    height: 56,
                    borderRadius: borderRadius.m,
                    borderColor: color.primary._500,
                    borderWidth: borderWidth.m,
                }}
            />

            <Text
                numberOfLines={2}
                style={{
                    flex: 1,
                    fontSize: fontSize.xl2,
                    color: color.text._100,
                }}>
                {profileName}
            </Text>
        </TouchableOpacity>
    )
}

export default UserInfo
