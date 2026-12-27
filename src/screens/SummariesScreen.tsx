import { useState } from 'react'
import { FlatList, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import ThemedButton from '@components/buttons/ThemedButton'
import ThemedSlider from '@components/input/ThemedSlider'
import ThemedSwitch from '@components/input/ThemedSwitch'
import ThemedTextInput from '@components/input/ThemedTextInput'
import Alert from '@components/views/Alert'
import HeaderTitle from '@components/views/HeaderTitle'
import { generateSummary } from '@lib/engine/Inference'
import { useAsyncLiveQuery } from '@lib/hooks/AsyncLiveQuery'
import { Chats } from '@lib/state/Chat'
import { Logger } from '@lib/state/Logger'
import {
    ChatSummary,
    defaultSummaryPrompt,
    isSummaryStale,
    selectNextRange,
    sourceKey,
    Summaries,
} from '@lib/state/Summaries'
import { Theme } from '@lib/theme/ThemeManager'

const noSummaries: ChatSummary[] = []
const defaultFlags = { use_summaries: true, summary_notice_dismissed: false }

const SummaryItem = ({ summary, stale }: { summary: ChatSummary; stale: boolean }) => {
    const { spacing } = Theme.useTheme()
    const styles = useStyles()
    const messages = Chats.useChatState((state) => state.data?.messages) ?? []
    const [draft, setDraft] = useState(summary.content)
    const covered = messages.filter(
        (m) => m.id >= summary.start_entry_id && m.id <= summary.end_entry_id
    )
    const dirty = draft !== summary.content

    const confirmDelete = () =>
        Alert.alert({
            title: 'Delete Summary',
            description: 'Delete this summary? The original messages are kept.',
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Delete',
                    type: 'warning',
                    onPress: () => Summaries.db.mutate.remove(summary.chat_id, summary.id),
                },
            ],
        })

    return (
        <View style={styles.item}>
            <Text style={styles.meta}>
                {covered.length} message{covered.length === 1 ? '' : 's'}
                {stale ? '  /  source changed' : ''}
            </Text>
            <ThemedTextInput value={draft} onChangeText={setDraft} multiline numberOfLines={6} />
            <ThemedSwitch
                label="Use in context"
                value={summary.enabled}
                onChangeValue={(enabled) => Summaries.db.mutate.update(summary.id, { enabled })}
            />
            <View style={{ flexDirection: 'row', columnGap: spacing.m, flexWrap: 'wrap' }}>
                {(dirty || stale) && (
                    <ThemedButton
                        label={stale && !dirty ? 'Keep as is' : 'Save'}
                        onPress={() =>
                            Summaries.db.mutate.update(summary.id, {
                                content: draft,
                                source_key: sourceKey(covered),
                            })
                        }
                    />
                )}
                <ThemedButton label="Delete" variant="critical" onPress={confirmDelete} />
            </View>
        </View>
    )
}

const SummarySettingsForm = () => {
    const { spacing } = Theme.useTheme()
    const settings = Summaries.useSettingsStore()
    return (
        <View style={{ rowGap: spacing.m }}>
            <ThemedTextInput
                label="Summarizer prompt"
                description="Sent as the task instructions. Macros like {{char}} and {{user}} work."
                value={settings.prompt}
                onChangeText={(prompt) => settings.update({ prompt })}
                multiline
                numberOfLines={6}
            />
            <ThemedButton
                label="Reset prompt"
                variant="tertiary"
                onPress={() => settings.update({ prompt: defaultSummaryPrompt })}
            />
            <ThemedSlider
                label="Reminder threshold (% of context)"
                value={settings.noticeThreshold}
                onValueChange={(noticeThreshold) => settings.update({ noticeThreshold })}
                min={10}
                max={100}
                step={5}
            />
            <ThemedSlider
                label="Max history per summary (%)"
                value={settings.maxCoverage}
                onValueChange={(maxCoverage) => settings.update({ maxCoverage })}
                min={10}
                max={100}
                step={5}
            />
            <ThemedSlider
                label="Summary output tokens"
                value={settings.maxOutputTokens}
                onValueChange={(maxOutputTokens) => settings.update({ maxOutputTokens })}
                min={128}
                max={4096}
                step={128}
            />
            <ThemedSwitch
                label="Warn when summarized messages change"
                value={settings.warnOnSourceChanges}
                onChangeValue={(warnOnSourceChanges) => settings.update({ warnOnSourceChanges })}
            />
        </View>
    )
}

const SummariesScreen = () => {
    const { spacing } = Theme.useTheme()
    const styles = useStyles()
    const chatId = Chats.useChatState((state) => state.data?.id)
    const messages = Chats.useChatState((state) => state.data?.messages) ?? []
    const settings = Summaries.useSettingsStore()
    const [streaming, setStreaming] = useState<string>()
    const [showSettings, setShowSettings] = useState(false)
    const { data: summaries } = useAsyncLiveQuery(
        `summaries:${chatId ?? -1}`,
        () => (chatId ? Summaries.db.query.list(chatId) : Promise.resolve(noSummaries)),
        ['chat_summaries'],
        noSummaries
    )
    const { data: flags } = useAsyncLiveQuery(
        `summary-flags:${chatId ?? -1}`,
        () => (chatId ? Summaries.db.query.chatFlags(chatId) : Promise.resolve(defaultFlags)),
        ['chats'],
        defaultFlags
    )
    const nextRange = selectNextRange(messages, summaries, settings.maxCoverage)

    const generate = async () => {
        if (!chatId || nextRange.length === 0) return
        setStreaming('')
        await generateSummary({
            chatId: chatId,
            range: nextRange,
            onData: setStreaming,
            onEnd: async (content) => {
                await Summaries.db.mutate.create({
                    chatId: chatId,
                    content: content,
                    messages: nextRange,
                })
                setStreaming(undefined)
                Logger.infoToast('Summary saved')
            },
            onError: () => setStreaming(undefined),
        })
    }

    if (!chatId)
        return (
            <SafeAreaView style={{ flex: 1 }}>
                <HeaderTitle title="Summaries" />
                <Text style={styles.empty}>Open a chat to manage its summaries.</Text>
            </SafeAreaView>
        )

    return (
        <SafeAreaView edges={['bottom']} style={{ flex: 1, paddingTop: spacing.xl }}>
            <HeaderTitle title="Summaries" />
            <FlatList
                style={{ paddingHorizontal: spacing.xl }}
                contentContainerStyle={{ rowGap: spacing.m, paddingBottom: spacing.xl2 }}
                data={summaries}
                keyExtractor={(item) => item.id.toString()}
                ListHeaderComponent={
                    <View style={{ rowGap: spacing.m, marginBottom: spacing.m }}>
                        <ThemedSwitch
                            label="Use summaries in this chat"
                            description="Off sends the full history. Summaries are kept either way."
                            value={flags.use_summaries}
                            onChangeValue={(use_summaries) =>
                                Summaries.db.mutate.setChatFlags(chatId, { use_summaries })
                            }
                        />
                        <ThemedButton
                            label={
                                streaming !== undefined
                                    ? 'Generating...'
                                    : nextRange.length
                                      ? `Summarize next ${nextRange.length} messages`
                                      : 'Nothing to summarize yet'
                            }
                            variant={
                                streaming !== undefined || !nextRange.length
                                    ? 'disabled'
                                    : 'primary'
                            }
                            onPress={generate}
                        />
                        {streaming !== undefined && !!streaming && (
                            <Text style={styles.streaming}>{streaming}</Text>
                        )}
                        <ThemedButton
                            label={showSettings ? 'Hide settings' : 'Summary settings'}
                            variant="secondary"
                            onPress={() => setShowSettings(!showSettings)}
                        />
                        {showSettings && <SummarySettingsForm />}
                    </View>
                }
                renderItem={({ item }) => (
                    <SummaryItem
                        summary={item}
                        stale={settings.warnOnSourceChanges && isSummaryStale(item, messages)}
                    />
                )}
                ListEmptyComponent={<Text style={styles.empty}>No summaries yet.</Text>}
            />
        </SafeAreaView>
    )
}

export default SummariesScreen

const useStyles = () => {
    const { color, spacing, fontSize } = Theme.useTheme()
    return StyleSheet.create({
        item: {
            padding: spacing.l,
            borderRadius: spacing.m,
            backgroundColor: color.neutral._200,
            rowGap: spacing.m,
        },
        meta: { color: color.text._400, fontSize: fontSize.s },
        streaming: { color: color.text._300, fontStyle: 'italic' },
        empty: {
            color: color.text._400,
            fontStyle: 'italic',
            textAlign: 'center',
            padding: spacing.xl2,
        },
    })
}
