import { AntDesign } from '@expo/vector-icons'
import { usePreventRemove } from '@react-navigation/core'
import { useRouter } from 'expo-router'
import { useState } from 'react'
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native'
import { SafeAreaView } from 'react-native-safe-area-context'

import Alert from '@components/views/Alert'
import ContextMenu from '@components/views/ContextMenu'
import HeaderButton from '@components/views/HeaderButton'
import HeaderTitle from '@components/views/HeaderTitle'
import { useAsyncLiveQuery } from '@lib/hooks/AsyncLiveQuery'
import { Logger } from '@lib/state/Logger'
import { Lorebooks } from '@lib/state/Lorebooks'
import { Theme } from '@lib/theme/ThemeManager'

type LorebookListItem = Awaited<ReturnType<typeof Lorebooks.db.query.summaryList>>[number]
type LorebookEntryItem = Awaited<ReturnType<typeof Lorebooks.db.query.entries>>[number]
const noLorebooks: LorebookListItem[] = []
const noEntries: LorebookEntryItem[] = []

const getLinkedCharacterNames = (item: LorebookListItem) => {
    return item.lorebooks
        .map((link) => link.character?.name)
        .filter((name): name is string => !!name?.trim())
}

const parseEntryKeys = (keys: string) => {
    try {
        const parsed = JSON.parse(keys)
        if (Array.isArray(parsed))
            return parsed.filter((key): key is string => typeof key === 'string' && !!key.trim())
    } catch {}

    return keys
        .split(',')
        .map((key) => key.trim())
        .filter(Boolean)
}

const LorebookItem = ({
    item,
    onPress,
    onDelete,
    onToggleGlobal,
}: {
    item: LorebookListItem
    onPress: () => void
    onDelete: (close: () => void) => void
    onToggleGlobal: (close: () => void) => void
}) => {
    const styles = useStyles()
    const entryCount = item.entryCount
    const linkedCharacters = getLinkedCharacterNames(item)

    return (
        <ContextMenu
            triggerAccessibilityLabel={`${item.name}, ${entryCount} ${entryCount === 1 ? 'entry' : 'entries'}`}
            onPress={onPress}
            longPress
            delayLongPress={300}
            placement="center"
            buttons={[
                {
                    label: item.global ? 'Remove Global' : 'Make Global',
                    icon: 'global',
                    onPress: onToggleGlobal,
                },
                { label: 'Delete', icon: 'delete', onPress: onDelete, variant: 'warning' },
            ]}>
            <View pointerEvents="none" style={styles.item}>
                <View style={styles.itemHeader}>
                    <Text numberOfLines={1} style={styles.title}>
                        {item.name}
                    </Text>
                    <Text style={styles.count}>
                        {entryCount} {entryCount === 1 ? 'entry' : 'entries'}
                    </Text>
                </View>

                {!!item.description.trim() && (
                    <Text numberOfLines={2} style={styles.description}>
                        {item.description}
                    </Text>
                )}

                <Text numberOfLines={2} style={styles.meta}>
                    {item.global
                        ? 'Global: applies to every chat'
                        : linkedCharacters.length > 0
                          ? `Linked to ${linkedCharacters.join(', ')}`
                          : 'Not linked to a character'}
                </Text>
            </View>
        </ContextMenu>
    )
}

const EntryKeys = ({ label, keys }: { label: string; keys: string[] }) => {
    const styles = useStyles()
    if (keys.length === 0) return null

    return (
        <View style={styles.keySection}>
            <Text style={styles.keyLabel}>{label}</Text>
            <View style={styles.keyList}>
                {keys.map((key) => (
                    <Text key={key} numberOfLines={1} style={styles.keyPill}>
                        {key}
                    </Text>
                ))}
            </View>
        </View>
    )
}

const EntryItem = ({ item, index }: { item: LorebookEntryItem; index: number }) => {
    const styles = useStyles()
    const [expanded, setExpanded] = useState(false)
    const keys = parseEntryKeys(item.keys)
    const secondaryKeys = parseEntryKeys(item.secondary_keys)
    const meta = [
        item.enable ? 'Enabled' : 'Disabled',
        item.case_sensitive ? 'Case-sensitive' : 'Case-insensitive',
        `Priority ${item.priority ?? 100}`,
        `Order ${item.insertion_order ?? 100}`,
    ]

    return (
        <View style={styles.entryItem}>
            <View style={styles.itemHeader}>
                <Text numberOfLines={1} style={styles.entryTitle}>
                    {item.name || `Entry ${index + 1}`}
                </Text>
                <Text style={item.enable ? styles.enabledBadge : styles.disabledBadge}>
                    {item.enable ? 'ON' : 'OFF'}
                </Text>
            </View>

            <Text style={styles.meta}>{meta.join('  /  ')}</Text>
            <EntryKeys label="Keys" keys={keys} />
            <EntryKeys label="Secondary Keys" keys={secondaryKeys} />

            {!!item.content.trim() && (
                <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${expanded ? 'Collapse' : 'Expand'} ${item.name || `entry ${index + 1}`} content`}
                    accessibilityState={{ expanded }}
                    style={styles.contentToggle}
                    onPress={() => setExpanded(!expanded)}>
                    <View style={styles.contentToggleHeader}>
                        <Text style={styles.keyLabel}>Content</Text>
                        <Text style={styles.expandLabel}>{expanded ? 'Collapse' : 'Expand'}</Text>
                    </View>
                    <Text
                        style={styles.entryContent}
                        numberOfLines={expanded ? undefined : 3}
                        ellipsizeMode="tail">
                        {item.content}
                    </Text>
                </Pressable>
            )}
        </View>
    )
}

const LorebookManagerScreen = () => {
    // eslint-disable-next-line react-compiler/react-compiler
    'use no memo'
    const { color, spacing } = Theme.useTheme()
    const router = useRouter()
    const { data: lorebooks, updatedAt: lorebooksUpdatedAt } = useAsyncLiveQuery(
        'lorebooks:summary',
        Lorebooks.db.query.summaryList,
        ['lorebooks', 'lorebook_entries', 'character_lorebooks', 'characters'],
        noLorebooks
    )
    const [selectedLorebookId, setSelectedLorebookId] = useState<number>()
    const selectedLorebook = lorebooks.find((item) => item.id === selectedLorebookId)
    const { data: selectedEntries, updatedAt: entriesUpdatedAt } = useAsyncLiveQuery(
        `lorebooks:entries:${selectedLorebookId ?? -1}`,
        () =>
            selectedLorebookId === undefined
                ? Promise.resolve(noEntries)
                : Lorebooks.db.query.entries(selectedLorebookId),
        ['lorebook_entries'],
        noEntries
    )

    usePreventRemove(!!selectedLorebook, () => {
        setSelectedLorebookId(undefined)
    })

    const confirmDelete = (item: LorebookListItem, close: () => void) => {
        close()
        Alert.alert({
            title: 'Delete Lorebook',
            description: `Are you sure you want to delete '${item.name}'?\nThis cannot be undone.`,
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Delete Lorebook',
                    type: 'warning',
                    onPress: async () => {
                        await Lorebooks.db.mutate.deleteById(item.id)
                        if (selectedLorebookId === item.id) setSelectedLorebookId(undefined)
                        Logger.infoToast(`Deleted '${item.name}'`)
                    },
                },
            ],
        })
    }

    return (
        <SafeAreaView
            edges={['bottom']}
            style={{
                paddingTop: spacing.xl,
                paddingBottom: spacing.xl2,
                flex: 1,
            }}>
            <HeaderTitle title={selectedLorebook?.name ?? 'Lorebooks'} />
            <HeaderButton
                headerRight={() =>
                    !selectedLorebook && (
                        <Pressable
                            accessibilityRole="button"
                            accessibilityLabel="Lorebook settings"
                            hitSlop={10}
                            style={{ marginRight: spacing.xl }}
                            onPress={() => router.push('/lorebooks/settings')}>
                            <AntDesign name="setting" size={24} color={color.text._300} />
                        </Pressable>
                    )
                }
            />

            {selectedLorebook ? (
                selectedEntries.length > 0 ? (
                    <FlatList
                        style={{ paddingHorizontal: spacing.xl }}
                        contentContainerStyle={{
                            rowGap: spacing.m,
                            paddingBottom: spacing.xl2,
                        }}
                        data={selectedEntries}
                        keyExtractor={(item) => item.id.toString()}
                        renderItem={({ item, index }) => <EntryItem item={item} index={index} />}
                        removeClippedSubviews={false}
                        showsVerticalScrollIndicator={false}
                    />
                ) : !entriesUpdatedAt ? (
                    <View style={{ flex: 1 }} />
                ) : (
                    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                        <AntDesign name="book" size={64} color={color.text._700} />
                        <Text
                            style={{
                                color: color.text._400,
                                fontStyle: 'italic',
                                marginTop: spacing.l,
                            }}>
                            No Entries Added
                        </Text>
                    </View>
                )
            ) : lorebooks.length > 0 ? (
                <FlatList
                    style={{ paddingHorizontal: spacing.xl }}
                    contentContainerStyle={{ rowGap: spacing.m, paddingBottom: spacing.xl2 }}
                    data={lorebooks}
                    keyExtractor={(item) => item.id.toString()}
                    renderItem={({ item }) => (
                        <LorebookItem
                            item={item}
                            onPress={() => setSelectedLorebookId(item.id)}
                            onDelete={(close) => confirmDelete(item, close)}
                            onToggleGlobal={async (close) => {
                                close()
                                await Lorebooks.db.mutate.setGlobal(item.id, !item.global)
                                Logger.infoToast(
                                    item.global
                                        ? `'${item.name}' is no longer global`
                                        : `'${item.name}' now applies to every chat`
                                )
                            }}
                        />
                    )}
                    removeClippedSubviews={false}
                    showsVerticalScrollIndicator={false}
                />
            ) : !lorebooksUpdatedAt ? (
                <View style={{ flex: 1 }} />
            ) : (
                <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}>
                    <AntDesign name="book" size={64} color={color.text._700} />
                    <Text
                        style={{
                            color: color.text._400,
                            fontStyle: 'italic',
                            marginTop: spacing.l,
                        }}>
                        No Lorebooks Added
                    </Text>
                </View>
            )}
        </SafeAreaView>
    )
}

export default LorebookManagerScreen

const useStyles = () => {
    const { color, spacing, borderWidth, fontSize } = Theme.useTheme()
    return StyleSheet.create({
        item: {
            borderColor: color.neutral._300,
            borderWidth: borderWidth.m,
            borderRadius: spacing.m,
            paddingHorizontal: spacing.xl,
            paddingVertical: spacing.l,
            rowGap: spacing.s,
        },
        itemHeader: {
            flexDirection: 'row',
            alignItems: 'center',
            columnGap: spacing.l,
        },
        title: {
            color: color.text._100,
            fontSize: fontSize.l,
            flex: 1,
        },
        count: {
            color: color.primary._400,
            fontSize: fontSize.m,
        },
        entryItem: {
            borderColor: color.neutral._300,
            borderWidth: borderWidth.m,
            borderRadius: spacing.m,
            paddingHorizontal: spacing.xl,
            paddingVertical: spacing.l,
            rowGap: spacing.m,
        },
        entryTitle: {
            color: color.text._100,
            fontSize: fontSize.l,
            flex: 1,
        },
        enabledBadge: {
            color: color.primary._400,
            fontSize: fontSize.s,
        },
        disabledBadge: {
            color: color.text._600,
            fontSize: fontSize.s,
        },
        description: {
            color: color.text._300,
            fontSize: fontSize.m,
        },
        meta: {
            color: color.text._500,
            fontSize: fontSize.s,
        },
        keySection: {
            rowGap: spacing.s,
        },
        keyLabel: {
            color: color.text._400,
            fontSize: fontSize.s,
        },
        keyList: {
            flexDirection: 'row',
            flexWrap: 'wrap',
            gap: spacing.s,
        },
        keyPill: {
            color: color.text._200,
            borderColor: color.neutral._400,
            borderWidth: borderWidth.s,
            borderRadius: spacing.s,
            paddingHorizontal: spacing.m,
            paddingVertical: spacing.xs,
            maxWidth: '100%',
        },
        entryContent: {
            color: color.text._200,
            fontSize: fontSize.m,
            lineHeight: 20,
        },
        contentToggle: {
            borderColor: color.neutral._300,
            borderWidth: borderWidth.s,
            borderRadius: spacing.m,
            paddingHorizontal: spacing.l,
            paddingVertical: spacing.m,
            rowGap: spacing.s,
        },
        contentToggleHeader: {
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            columnGap: spacing.l,
        },
        expandLabel: {
            color: color.primary._400,
            fontSize: fontSize.s,
        },
    })
}
