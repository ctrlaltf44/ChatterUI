import { useRouter } from 'expo-router'
import { Pressable, View } from 'react-native'

import TText from '@components/text/TText'
import { useAsyncLiveQuery } from '@lib/hooks/AsyncLiveQuery'
import { Summaries, useContextUsage } from '@lib/state/Summaries'
import { Theme } from '@lib/theme/ThemeManager'

const defaultFlags = { use_summaries: true, summary_notice_dismissed: false }

// Reminder only; summaries are never generated automatically.
const SummaryNotice = ({ chatId }: { chatId: number }) => {
    const { color, spacing, borderRadius } = Theme.useTheme()
    const router = useRouter()
    const threshold = Summaries.useSettingsStore((state) => state.noticeThreshold)
    const usage = useContextUsage((state) => state.usage[chatId])
    const { data: flags } = useAsyncLiveQuery(
        `summary-flags:${chatId}`,
        () => Summaries.db.query.chatFlags(chatId),
        ['chats'],
        defaultFlags
    )
    if (!usage || flags.summary_notice_dismissed) return null
    const percent = Math.round((usage.used / usage.capacity) * 100)
    if (percent < threshold) return null

    return (
        <View
            style={{
                marginHorizontal: 8,
                marginTop: 8,
                paddingVertical: spacing.sm,
                paddingHorizontal: spacing.m,
                borderRadius: borderRadius.m,
                borderWidth: 1,
                borderColor: color.primary._500,
                backgroundColor: color.neutral._100 + 'ee',
                flexDirection: 'row',
                alignItems: 'center',
                columnGap: 8,
            }}>
            <Pressable
                style={{ flex: 1 }}
                accessibilityRole="button"
                accessibilityLabel="Open summaries"
                onPress={() => router.push('/summaries')}>
                <TText style={{ fontSize: 14 }}>Context is {percent}% full</TText>
                <TText color="700" style={{ fontSize: 12 }}>
                    Tap to summarize older messages
                </TText>
            </Pressable>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel="Dismiss summary reminder"
                hitSlop={10}
                onPress={() =>
                    Summaries.db.mutate.setChatFlags(chatId, { summary_notice_dismissed: true })
                }>
                <TText color="700" style={{ fontSize: 14 }}>
                    Dismiss
                </TText>
            </Pressable>
        </View>
    )
}

export default SummaryNotice
