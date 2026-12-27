import { AntDesign } from '@expo/vector-icons'
import { memo } from 'react'
import { StyleSheet, Text, View } from 'react-native'
import { useMMKVBoolean } from 'react-native-mmkv'
import { useShallow } from 'zustand/react/shallow'

import Avatar from '@components/views/Avatar'
import { AppSettings } from '@lib/constants/GlobalValues'
import { Characters, CharInfo } from '@lib/state/Characters'
import { CharacterSorter } from '@lib/state/CharacterSorter'
import { Theme } from '@lib/theme/ThemeManager'
import { getFriendlyTimeStamp } from '@lib/utils/Time'

import CharacterEditPopup from './CharacterEditPopup'
import CharacterListingTags from './CharacterListingTags'

type CharacterListingProps = {
    character: CharInfo
    nowLoading: boolean
    setNowLoading: (b: boolean) => void
}

const CharacterListing: React.FC<CharacterListingProps> = ({
    character,
    nowLoading,
    setNowLoading,
}) => {
    const [showTags] = useMMKVBoolean(AppSettings.ShowTags)
    const { setShowSearch, setTagFilter, tagFilter } = CharacterSorter.useSorterStore(
        useShallow((state) => ({
            setShowSearch: state.setShowSearch,
            setTagFilter: state.setTagFilter,
            tagFilter: state.tagFilter,
        }))
    )
    const styles = useStyles()
    const { color } = Theme.useTheme()

    const previewText = character.description.trim().replace(/\s+/g, ' ')
    const usageText = character.chatCount
        ? `${character.chatCount.toLocaleString()} chat${character.chatCount === 1 ? '' : 's'} · ${character.messageCount.toLocaleString()} messages`
        : 'No chats yet'
    const secondaryText = character.creator.trim()
        ? `By ${character.creator.trim()} · ${usageText}`
        : usageText
    const activityTime = character.lastChatModified || character.last_modified

    return (
        <View>
            <CharacterEditPopup
                character={character}
                setNowLoading={setNowLoading}
                nowLoading={nowLoading}>
                <View style={styles.longButtonContainer}>
                    <Avatar
                        targetImage={Characters.getImageDir(character.image_id)}
                        style={styles.avatar}
                    />

                    <View style={{ flex: 1, paddingLeft: 12 }}>
                        <View style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
                            <View style={styles.nameRow}>
                                {character.favorite && (
                                    <AntDesign name="star" size={16} color={color.primary._500} />
                                )}
                                <Text style={styles.nametag} numberOfLines={2}>
                                    {character.name}
                                </Text>
                            </View>
                            <Text style={styles.timestamp}>
                                {getFriendlyTimeStamp(activityTime)}
                            </Text>
                        </View>
                        <Text numberOfLines={1} ellipsizeMode="tail" style={styles.creatorText}>
                            {secondaryText}
                        </Text>
                        {!!previewText && (
                            <Text numberOfLines={1} ellipsizeMode="tail" style={styles.previewText}>
                                {previewText}
                            </Text>
                        )}
                    </View>
                </View>
            </CharacterEditPopup>
            <CharacterListingTags
                tags={character.tags}
                showTags={showTags!}
                onPress={(tag: string) => {
                    setShowSearch(true)
                    if (tagFilter.includes(tag)) return
                    setTagFilter([...tagFilter, tag])
                }}
            />
        </View>
    )
}

export default memo(CharacterListing)

const useStyles = () => {
    const { color, spacing, borderRadius, fontSize } = Theme.useTheme()

    return StyleSheet.create({
        longButtonContainer: {
            flexDirection: 'row',
            backgroundColor: color.neutral._100,
            borderRadius: borderRadius.m,
            flex: 1,
            paddingVertical: spacing.l,
            paddingHorizontal: spacing.xl,
        },

        avatar: {
            width: 48,
            height: 48,
            borderRadius: borderRadius.l,
            backgroundColor: color.neutral._200,
            borderColor: color.neutral._200,
            borderWidth: 1,
        },

        nameRow: {
            flex: 1,
            flexDirection: 'row',
            alignItems: 'center',
            columnGap: spacing.s,
        },

        nametag: {
            flex: 1,
            fontSize: fontSize.l,
            fontWeight: '500',
            color: color.text._100,
        },

        timestamp: {
            fontSize: fontSize.s,
            color: color.text._400,
        },

        creatorText: {
            marginTop: spacing.s,
            color: color.text._400,
        },

        previewText: {
            marginTop: 2,
            color: color.text._500,
        },
    })
}
