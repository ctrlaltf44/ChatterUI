import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { Storage } from '@lib/enums/Storage'
import { createMMKVStorage } from '@lib/storage/MMKV'

export type SearchOrder = 'asc' | 'desc'
export type SearchType =
    | 'last_chat'
    | 'chat_count'
    | 'message_count'
    | 'favorite'
    | 'name'
    | 'modified'
    | 'created'
    | 'creator'
export type SearchScope = 'all' | 'name' | 'creator' | 'content'
export type ChatFilter = 'all' | 'started' | 'unstarted'
export type TagMatch = 'all' | 'any'
export type FavoriteFilter = 'all' | 'favorites'

type CharacterListSorterProps = {
    showSearch: boolean
    searchOrder: SearchOrder
    searchType: SearchType
    searchScope: SearchScope
    chatFilter: ChatFilter
    tagMatch: TagMatch
    favoriteFilter: FavoriteFilter
    setShowSearch: (b: boolean) => void
    tagFilter: string[]
    textFilter: string
    setOrder: (order: SearchOrder) => void
    setType: (type: SearchType) => void
    setSearchScope: (scope: SearchScope) => void
    setChatFilter: (filter: ChatFilter) => void
    setTagMatch: (match: TagMatch) => void
    setFavoriteFilter: (filter: FavoriteFilter) => void
    setTextFilter: (value: string) => void
    setTagFilter: (filter: string[]) => void
    clearFilters: () => void
}

export namespace CharacterSorter {
    export const useSorterStore = create<CharacterListSorterProps>()(
        persist(
            (set) => ({
                showSearch: false,
                searchType: 'modified',
                searchOrder: 'desc',
                searchScope: 'all',
                chatFilter: 'all',
                tagMatch: 'all',
                favoriteFilter: 'all',
                textFilter: '',
                tagFilter: [],
                setShowSearch: (showSearch) => set({ showSearch }),
                setTextFilter: (textFilter) => set({ textFilter }),
                setTagFilter: (tagFilter) => set({ tagFilter }),
                setOrder: (searchOrder) => set({ searchOrder }),
                setType: (searchType) => set({ searchType }),
                setSearchScope: (searchScope) => set({ searchScope }),
                setChatFilter: (chatFilter) => set({ chatFilter }),
                setTagMatch: (tagMatch) => set({ tagMatch }),
                setFavoriteFilter: (favoriteFilter) => set({ favoriteFilter }),
                clearFilters: () =>
                    set({
                        textFilter: '',
                        tagFilter: [],
                        searchScope: 'all',
                        chatFilter: 'all',
                        tagMatch: 'all',
                        favoriteFilter: 'all',
                    }),
            }),
            {
                name: Storage.CharacterSearch,
                storage: createMMKVStorage(),
                version: 2,
                partialize: (item) => ({
                    searchType: item.searchType,
                    searchOrder: item.searchOrder,
                    searchScope: item.searchScope,
                    chatFilter: item.chatFilter,
                    tagMatch: item.tagMatch,
                    favoriteFilter: item.favoriteFilter,
                }),
            }
        )
    )
}
