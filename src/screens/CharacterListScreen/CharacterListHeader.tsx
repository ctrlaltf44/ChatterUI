import { count, eq, notInArray } from 'drizzle-orm'
import { useFocusEffect } from 'expo-router'
import { ReactNode, useCallback, useMemo, useState } from 'react'
import { BackHandler, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { useMMKVBoolean } from 'react-native-mmkv'
import { useShallow } from 'zustand/react/shallow'

import ThemedButton from '@components/buttons/ThemedButton'
import StringArrayEditor from '@components/input/StringArrayEditor'
import ThemedTextInput from '@components/input/ThemedTextInput'
import { readDb } from '@db'
import { AppSettings } from '@lib/constants/GlobalValues'
import { useAsyncLiveQuery } from '@lib/hooks/AsyncLiveQuery'
import {
    CharacterSorter,
    ChatFilter,
    FavoriteFilter,
    SearchScope,
    TagMatch,
} from '@lib/state/CharacterSorter'
import { Logger } from '@lib/state/Logger'
import { TagHider } from '@lib/state/TagHider'
import { Theme } from '@lib/theme/ThemeManager'
import { characterTags, tags } from 'db/schema'

import SortButton from './SortButton'

const noTags: { tag: string; tagCount: number }[] = []
const tagEditorStyle = { flex: 0 }

type CharacterListHeaderProps = {
    resultCount: number
    loadedCount: number
}

type FilterButtonProps = {
    active: boolean
    children: ReactNode
    onPress: () => void
}

const FilterButton: React.FC<FilterButtonProps> = ({ active, children, onPress }) => {
    const styles = useStyles()
    return (
        <TouchableOpacity
            accessibilityRole="button"
            accessibilityState={{ selected: active }}
            onPress={onPress}
            style={active ? styles.filterButtonActive : styles.filterButton}>
            <Text style={active ? styles.filterTextActive : styles.filterText}>{children}</Text>
        </TouchableOpacity>
    )
}

const CharacterListHeader: React.FC<CharacterListHeaderProps> = ({ resultCount, loadedCount }) => {
    const [useTagHider, setUseTagHider] = useMMKVBoolean(AppSettings.UseTagHider)
    const {
        showSearch,
        setShowSearch,
        textFilter,
        setTextFilter,
        tagFilter,
        setTagFilter,
        searchScope,
        setSearchScope,
        chatFilter,
        setChatFilter,
        favoriteFilter,
        setFavoriteFilter,
        tagMatch,
        setTagMatch,
        clearFilters,
    } = CharacterSorter.useSorterStore(
        useShallow((state) => ({
            showSearch: state.showSearch,
            setShowSearch: state.setShowSearch,
            textFilter: state.textFilter,
            setTextFilter: state.setTextFilter,
            tagFilter: state.tagFilter,
            setTagFilter: state.setTagFilter,
            searchScope: state.searchScope,
            setSearchScope: state.setSearchScope,
            chatFilter: state.chatFilter,
            setChatFilter: state.setChatFilter,
            favoriteFilter: state.favoriteFilter,
            setFavoriteFilter: state.setFavoriteFilter,
            tagMatch: state.tagMatch,
            setTagMatch: state.setTagMatch,
            clearFilters: state.clearFilters,
        }))
    )

    const { color } = Theme.useTheme()
    const styles = useStyles()
    const [showTags, setShowTags] = useMMKVBoolean(AppSettings.ShowTags)
    const hiddenTags = TagHider.useHiddenTags()
    // Collapsed by default so the results stay visible above the keyboard while typing.
    const [showFilters, setShowFilters] = useState(false)
    const activeFilterCount =
        (searchScope !== 'all' ? 1 : 0) +
        (chatFilter !== 'all' ? 1 : 0) +
        (favoriteFilter !== 'all' ? 1 : 0) +
        tagFilter.length
    const hasFilters =
        !!textFilter.trim() ||
        tagFilter.length > 0 ||
        chatFilter !== 'all' ||
        favoriteFilter !== 'all'

    const { data } = useAsyncLiveQuery(
        `characters:tags:${JSON.stringify(hiddenTags)}`,
        () => {
            const tagQuery = readDb
                .select({
                    tag: tags.tag,
                    tagCount: count(characterTags.tag_id),
                })
                .from(tags)
                .leftJoin(characterTags, eq(characterTags.tag_id, tags.id))
                .groupBy(tags.tag)
            return hiddenTags.length > 0
                ? tagQuery.where(notInArray(tags.tag, hiddenTags))
                : tagQuery
        },
        ['tags', 'character_tags'],
        noTags,
        true
    )

    const tagSuggestions = useMemo(
        () => [...data].sort((a, b) => b.tagCount - a.tagCount).map((item) => item.tag),
        [data]
    )

    useFocusEffect(
        useCallback(() => {
            if (!showSearch) return
            const handler = BackHandler.addEventListener('hardwareBackPress', () => {
                setShowSearch(false)
                return true
            })
            return () => handler.remove()
        }, [setShowSearch, showSearch])
    )

    const scopeOptions: { value: SearchScope; label: string }[] = [
        { value: 'all', label: 'Everything' },
        { value: 'name', label: 'Name' },
        { value: 'creator', label: 'Creator' },
        { value: 'content', label: 'Card text' },
    ]
    const chatOptions: { value: ChatFilter; label: string }[] = [
        { value: 'all', label: 'All' },
        { value: 'started', label: 'Has chats' },
        { value: 'unstarted', label: 'No chats' },
    ]
    const favoriteOptions: { value: FavoriteFilter; label: string }[] = [
        { value: 'all', label: 'All characters' },
        { value: 'favorites', label: 'Favorites only' },
    ]
    const tagMatchOptions: { value: TagMatch; label: string }[] = [
        { value: 'all', label: 'Match all tags' },
        { value: 'any', label: 'Match any tag' },
    ]

    return (
        <>
            <View style={styles.toolbar}>
                <ScrollView
                    horizontal
                    showsHorizontalScrollIndicator={false}
                    contentContainerStyle={styles.sortRow}>
                    <Text style={styles.toolbarLabel}>Sort</Text>
                    <SortButton type="last_chat" label="Chatted" />
                    <SortButton type="chat_count" label="Chats" />
                    <SortButton type="message_count" label="Messages" />
                    <SortButton type="favorite" label="Favorites" />
                    <SortButton type="modified" label="Updated" />
                    <SortButton type="name" label="Name" />
                    <SortButton type="creator" label="Creator" />
                    <SortButton type="created" label="Imported" />
                </ScrollView>
                <View style={styles.toolbarActions}>
                    <ThemedButton
                        accessibilityLabel={
                            showTags ? 'Hide character tags' : 'Show character tags'
                        }
                        accessibilityState={{ selected: !!showTags }}
                        iconName="tag"
                        variant="tertiary"
                        onPress={() => setShowTags(!showTags)}
                        iconStyle={{
                            color: showTags ? color.text._100 : color.text._700,
                        }}
                    />
                    <ThemedButton
                        accessibilityLabel={
                            showSearch ? 'Collapse character search' : 'Search characters'
                        }
                        accessibilityState={{ expanded: !!showSearch }}
                        variant="tertiary"
                        iconName={showSearch ? 'close' : 'search'}
                        onPress={() => setShowSearch(!showSearch)}
                        iconSize={24}
                        delayLongPress={5000}
                        onLongPress={() => {
                            setUseTagHider(!useTagHider)
                            Logger.infoToast('Hider ' + (!useTagHider ? 'Enabled' : 'Disabled'))
                        }}
                    />
                </View>
            </View>

            {showSearch && (
                <View style={styles.searchPanel}>
                    <View style={styles.searchRow}>
                        <ThemedTextInput
                            containerStyle={{ flex: 1 }}
                            value={textFilter}
                            onChangeText={setTextFilter}
                            placeholder="Search name, creator, card text, tag..."
                            autoFocus={!textFilter}
                            autoCorrect={false}
                            autoCapitalize="none"
                            returnKeyType="search"
                        />
                        {!!textFilter && (
                            <ThemedButton
                                accessibilityLabel="Clear search text"
                                iconName="close"
                                variant="tertiary"
                                onPress={() => setTextFilter('')}
                            />
                        )}
                        <ThemedButton
                            accessibilityLabel={showFilters ? 'Hide filters' : 'Show filters'}
                            accessibilityState={{ expanded: showFilters }}
                            iconName="filter"
                            variant="tertiary"
                            onPress={() => setShowFilters(!showFilters)}
                            iconStyle={{
                                color:
                                    showFilters || activeFilterCount > 0
                                        ? color.primary._500
                                        : color.text._700,
                            }}
                        />
                    </View>

                    {showFilters && (
                        <>
                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={styles.filterRow}>
                                {scopeOptions.map((option) => (
                                    <FilterButton
                                        key={option.value}
                                        active={searchScope === option.value}
                                        onPress={() => setSearchScope(option.value)}>
                                        {option.label}
                                    </FilterButton>
                                ))}
                            </ScrollView>

                            <View>
                                <Text style={styles.sectionLabel}>Chats</Text>
                                <ScrollView
                                    horizontal
                                    showsHorizontalScrollIndicator={false}
                                    contentContainerStyle={styles.filterRow}>
                                    {chatOptions.map((option) => (
                                        <FilterButton
                                            key={option.value}
                                            active={chatFilter === option.value}
                                            onPress={() => setChatFilter(option.value)}>
                                            {option.label}
                                        </FilterButton>
                                    ))}
                                </ScrollView>
                            </View>

                            <ScrollView
                                horizontal
                                showsHorizontalScrollIndicator={false}
                                contentContainerStyle={styles.filterRow}>
                                {favoriteOptions.map((option) => (
                                    <FilterButton
                                        key={option.value}
                                        active={favoriteFilter === option.value}
                                        onPress={() => setFavoriteFilter(option.value)}>
                                        {option.label}
                                    </FilterButton>
                                ))}
                            </ScrollView>

                            {data.length > 0 && (
                                <StringArrayEditor
                                    containerStyle={tagEditorStyle}
                                    suggestions={tagSuggestions}
                                    label="Filter by tags"
                                    value={tagFilter}
                                    setValue={setTagFilter}
                                    placeholder="Add tags..."
                                    filterOnly
                                    showSuggestionsOnEmpty
                                />
                            )}

                            {tagFilter.length > 1 && (
                                <ScrollView
                                    horizontal
                                    showsHorizontalScrollIndicator={false}
                                    contentContainerStyle={styles.filterRow}>
                                    {tagMatchOptions.map((option) => (
                                        <FilterButton
                                            key={option.value}
                                            active={tagMatch === option.value}
                                            onPress={() => setTagMatch(option.value)}>
                                            {option.label}
                                        </FilterButton>
                                    ))}
                                </ScrollView>
                            )}
                        </>
                    )}

                    <View style={styles.resultRow}>
                        <Text style={styles.resultText}>
                            {loadedCount < resultCount
                                ? `${resultCount} results, ${loadedCount} loaded`
                                : `${resultCount} result${resultCount === 1 ? '' : 's'}`}
                        </Text>
                        {activeFilterCount > 0 && !showFilters && (
                            <Text style={styles.resultText}>
                                {activeFilterCount} filter{activeFilterCount === 1 ? '' : 's'}
                            </Text>
                        )}
                        {hasFilters && (
                            <TouchableOpacity
                                accessibilityRole="button"
                                onPress={clearFilters}
                                style={styles.clearButton}>
                                <Text style={styles.clearText}>Clear filters</Text>
                            </TouchableOpacity>
                        )}
                    </View>
                </View>
            )}
        </>
    )
}

export default CharacterListHeader

const useStyles = () => {
    const { color, spacing, borderRadius, fontSize } = Theme.useTheme()

    return StyleSheet.create({
        toolbar: {
            flexDirection: 'row',
            alignItems: 'center',
            paddingLeft: spacing.m,
            paddingRight: spacing.s,
            paddingBottom: spacing.m,
            columnGap: spacing.s,
        },
        sortRow: {
            alignItems: 'center',
            columnGap: spacing.s,
            paddingRight: spacing.m,
        },
        toolbarLabel: {
            color: color.text._400,
            fontSize: fontSize.m,
        },
        toolbarActions: {
            flexDirection: 'row',
            columnGap: spacing.s,
        },
        searchPanel: {
            paddingHorizontal: spacing.m,
            paddingBottom: spacing.m,
            rowGap: spacing.m,
        },
        searchRow: {
            flexDirection: 'row',
            alignItems: 'center',
            columnGap: spacing.s,
        },
        filterRow: {
            columnGap: spacing.s,
            paddingRight: spacing.m,
        },
        filterButton: {
            minHeight: 38,
            justifyContent: 'center',
            paddingHorizontal: spacing.l,
            backgroundColor: color.neutral._200,
            borderRadius: borderRadius.xl,
        },
        filterButtonActive: {
            minHeight: 38,
            justifyContent: 'center',
            paddingHorizontal: spacing.l,
            backgroundColor: color.primary._300,
            borderRadius: borderRadius.xl,
        },
        filterText: {
            color: color.text._400,
        },
        filterTextActive: {
            color: color.text._100,
        },
        sectionLabel: {
            color: color.text._400,
            marginBottom: spacing.s,
        },
        resultRow: {
            minHeight: 38,
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            columnGap: spacing.m,
        },
        resultText: {
            color: color.text._400,
        },
        clearButton: {
            minHeight: 38,
            justifyContent: 'center',
            paddingHorizontal: spacing.l,
        },
        clearText: {
            color: color.primary._500,
        },
    })
}
