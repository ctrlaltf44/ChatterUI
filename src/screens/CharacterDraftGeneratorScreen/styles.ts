import { StyleSheet } from 'react-native'

import { Theme } from '@lib/theme/ThemeManager'

export const useStyles = () => {
    const { color, spacing } = Theme.useTheme()
    return StyleSheet.create({
        container: {
            flex: 1,
            backgroundColor: color.neutral._100,
        },
        content: {
            rowGap: spacing.xl,
            paddingHorizontal: spacing.xl,
            paddingTop: spacing.xl,
            paddingBottom: spacing.xl3,
        },
        title: {
            color: color.text._100,
            fontSize: 22,
            fontWeight: '600',
        },
        helperText: {
            color: color.text._500,
            marginTop: spacing.s,
        },
        reviewHeader: {
            flexDirection: 'row',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            rowGap: spacing.m,
        },
        sectionTitle: {
            color: color.text._100,
            fontSize: 20,
            fontWeight: '600',
        },
        historyButtons: {
            flexDirection: 'row',
        },
        generationActions: {
            flexDirection: 'row',
            alignItems: 'stretch',
        },
        revisionBox: {
            rowGap: spacing.m,
        },
        imageActions: {
            flexDirection: 'row',
            alignItems: 'center',
            flexWrap: 'wrap',
        },
        imageButton: {
            flex: 0,
            alignSelf: 'center',
            paddingHorizontal: spacing.m,
            paddingVertical: spacing.s,
        },
        imageButtonLabel: {
            flexShrink: 1,
        },
        footer: {
            flexDirection: 'row',
            paddingHorizontal: spacing.xl,
            paddingTop: spacing.m,
            paddingBottom: spacing.xl,
            borderTopColor: color.neutral._300,
            borderTopWidth: 1,
        },
    })
}
