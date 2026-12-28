import { FlashList, FlashListRef } from '@shopify/flash-list'
import { usePathname } from 'expo-router'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { useShallow } from 'zustand/react/shallow'

import Drawer from '@components/views/Drawer'
import HeaderButton from '@components/views/HeaderButton'
import HeaderTitle from '@components/views/HeaderTitle'
import { useAsyncLiveQuery } from '@lib/hooks/AsyncLiveQuery'
import { CharacterImportProgress, Characters, CharInfo } from '@lib/state/Characters'
import { CharacterSorter } from '@lib/state/CharacterSorter'
import { TagHider } from '@lib/state/TagHider'
import { Theme } from '@lib/theme/ThemeManager'

import CharacterListHeader from './CharacterListHeader'
import CharacterListing from './CharacterListing'
import CharacterNewMenu from './CharacterNewMenu'
import CharactersEmpty from './CharactersEmpty'
import CharactersSearchEmpty from './CharactersSearchEmpty'

const PAGE_SIZE = 50
// Everything the list query reads: card fields, tags, and chat/message counts.
const characterListTables = ['characters', 'character_tags', 'tags', 'chats', 'chat_entries']
const noCharacters: Awaited<ReturnType<typeof Characters.db.query.cardListQueryWindow>> = []
const noCount: { count: number }[] = []
const ListSeparator = () => <View style={{ height: 12 }} />

const CharacterList: React.FC = () => {
    const [nowLoading, setNowLoading] = useState(false)
    const [importProgress, setImportProgress] = useState<CharacterImportProgress>()
    const [pages, setPages] = useState(1)
    const [debouncedTextFilter, setDebouncedTextFilter] = useState('')
    const listRef = useRef<FlashListRef<CharInfo>>(null)
    const {
        searchType,
        searchOrder,
        searchScope,
        chatFilter,
        favoriteFilter,
        tagMatch,
        tagFilter,
        textFilter,
    } = CharacterSorter.useSorterStore(
        useShallow((state) => ({
            searchType: state.searchType,
            searchOrder: state.searchOrder,
            searchScope: state.searchScope,
            chatFilter: state.chatFilter,
            favoriteFilter: state.favoriteFilter,
            tagMatch: state.tagMatch,
            tagFilter: state.tagFilter,
            textFilter: state.textFilter,
        }))
    )
    const hiddenTags = TagHider.useHiddenTags()
    const { color, spacing, borderRadius } = Theme.useTheme()

    useEffect(() => {
        const timeout = setTimeout(() => setDebouncedTextFilter(textFilter), 200)
        return () => clearTimeout(timeout)
    }, [textFilter])

    useEffect(() => {
        setPages(1)
        listRef.current?.scrollToOffset({ offset: 0, animated: false })
    }, [
        searchType,
        searchOrder,
        searchScope,
        chatFilter,
        favoriteFilter,
        tagMatch,
        debouncedTextFilter,
        tagFilter,
        hiddenTags,
    ])

    const queryOptions = useMemo(
        () => ({
            type: 'character' as const,
            orderBy: searchType,
            direction: searchOrder,
            searchFilter: debouncedTextFilter,
            searchScope: searchScope,
            searchTags: tagFilter,
            tagMatch: tagMatch,
            hiddenTags: hiddenTags,
            chatFilter: chatFilter,
            favoriteFilter: favoriteFilter,
        }),
        [
            searchType,
            searchOrder,
            searchScope,
            chatFilter,
            favoriteFilter,
            tagMatch,
            debouncedTextFilter,
            tagFilter,
            hiddenTags,
        ]
    )

    const queryKey = JSON.stringify(queryOptions)
    const { data, updatedAt } = useAsyncLiveQuery(
        `characters:list:${queryKey}:${pages}`,
        () => Characters.db.query.cardListQueryWindow(queryOptions, PAGE_SIZE * pages),
        characterListTables,
        noCharacters,
        true
    )
    const { data: countRows, updatedAt: countUpdatedAt } = useAsyncLiveQuery(
        `characters:count:${queryKey}`,
        () => Characters.db.query.cardListCountQuery(queryOptions),
        characterListTables,
        noCount,
        true
    )

    const characterList: CharInfo[] = useMemo(
        () =>
            data.map((item) => ({
                ...item,
                latestChat: item.chats[0]?.id,
                last_modified: item.last_modified ?? 0,
                tags: item.tags.map((tag) => tag.tag.tag),
            })),
        [data]
    )
    const resultCount = countRows[0]?.count ?? characterList.length
    const renderItem = useCallback(
        ({ item }: { item: CharInfo }) => (
            <CharacterListing
                character={item}
                nowLoading={nowLoading}
                setNowLoading={setNowLoading}
            />
        ),
        [nowLoading]
    )
    const hasActiveFilters =
        !!textFilter.trim() ||
        tagFilter.length > 0 ||
        chatFilter !== 'all' ||
        favoriteFilter !== 'all'

    const path = usePathname()
    if (path !== '/') return null

    return (
        <View style={{ paddingTop: 16, paddingHorizontal: 8, flex: 1 }}>
            <HeaderTitle />
            <HeaderButton
                headerLeft={() => <Drawer.Button drawerID={Drawer.ID.SETTINGS} />}
                headerRight={() => (
                    <CharacterNewMenu
                        nowLoading={nowLoading}
                        setNowLoading={setNowLoading}
                        setImportProgress={setImportProgress}
                    />
                )}
            />

            <CharacterListHeader resultCount={resultCount} loadedCount={characterList.length} />
            {importProgress && (
                <View
                    style={{
                        backgroundColor: color.neutral._100,
                        borderRadius: borderRadius.m,
                        marginHorizontal: spacing.m,
                        marginBottom: spacing.m,
                        paddingHorizontal: spacing.l,
                        paddingVertical: spacing.m,
                    }}>
                    <Text style={{ color: color.text._100 }}>
                        Importing {importProgress.current} / {importProgress.total}
                    </Text>
                    {!!importProgress.name && (
                        <Text numberOfLines={1} style={{ color: color.text._400, marginTop: 2 }}>
                            {importProgress.name}
                        </Text>
                    )}
                </View>
            )}

            <View style={{ flex: 1 }}>
                <FlashList
                    ref={listRef}
                    showsVerticalScrollIndicator={false}
                    // One tap opens a result while the search keyboard is up.
                    keyboardShouldPersistTaps="handled"
                    keyboardDismissMode="on-drag"
                    contentContainerStyle={{ paddingBottom: spacing.xl }}
                    data={characterList}
                    extraData={nowLoading}
                    keyExtractor={(item) => item.id.toString()}
                    renderItem={renderItem}
                    ItemSeparatorComponent={ListSeparator}
                    onEndReachedThreshold={0.6}
                    onEndReached={() => {
                        if (characterList.length < resultCount) setPages((value) => value + 1)
                    }}
                    drawDistance={600}
                    maintainVisibleContentPosition={{ disabled: true }}
                    ListEmptyComponent={
                        updatedAt && countUpdatedAt ? (
                            hasActiveFilters ? (
                                <CharactersSearchEmpty />
                            ) : (
                                <CharactersEmpty />
                            )
                        ) : null
                    }
                />
            </View>
        </View>
    )
}

export default CharacterList
