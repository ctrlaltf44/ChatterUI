import React from 'react'
import { Text, TouchableOpacity, View } from 'react-native'

import { Theme } from '@lib/theme/ThemeManager'

type CharacterListingTagsProps = {
    tags: string[]
    onPress: (tag: string) => void
    showTags: boolean
}

const CharacterListingTags: React.FC<CharacterListingTagsProps> = ({ tags, onPress, showTags }) => {
    const { color, spacing, borderRadius, fontSize } = Theme.useTheme()

    if (!showTags || tags.length === 0) return

    const visibleTags = tags.slice(0, 6)
    const hiddenCount = tags.length - visibleTags.length

    return (
        <View
            style={{
                flexDirection: 'row',

                paddingLeft: 72,
                paddingRight: 16,
                alignItems: 'center',
            }}>
            <View
                style={{
                    flex: 1,
                    columnGap: 4,
                    rowGap: 4,
                    flexDirection: 'row',
                    overflow: 'hidden',
                    flexWrap: 'wrap',
                }}>
                {visibleTags.map((tag) => (
                    <TouchableOpacity
                        key={tag}
                        accessibilityRole="button"
                        accessibilityLabel={`Filter by ${tag}`}
                        onPress={() => onPress(tag)}>
                        <Text
                            style={{
                                color: color.text._200,
                                fontSize: fontSize.m,
                                borderWidth: 1,
                                borderColor: color.primary._200,
                                backgroundColor: color.primary._100,
                                paddingHorizontal: spacing.l,
                                paddingVertical: spacing.s,
                                borderRadius: borderRadius.xl,
                            }}>
                            {tag}
                        </Text>
                    </TouchableOpacity>
                ))}
                {hiddenCount > 0 && (
                    <Text
                        style={{
                            color: color.text._400,
                            paddingHorizontal: spacing.m,
                            paddingVertical: spacing.s,
                        }}>
                        +{hiddenCount}
                    </Text>
                )}
            </View>
        </View>
    )
}

export default CharacterListingTags
