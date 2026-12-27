import { create } from 'zustand'

type ChatSelectionState = {
    selectedIndices: number[]
    active: boolean
    ignoreTapUntil: number
    clear: () => void
    isSelected: (index: number) => boolean
    select: (index: number) => void
    start: (index: number) => void
    toggle: (index: number) => void
}

const uniqueSorted = (indices: number[]) => [...new Set(indices)].sort((a, b) => a - b)

export const useChatSelectionStore = create<ChatSelectionState>()((set, get) => ({
    selectedIndices: [],
    active: false,
    ignoreTapUntil: 0,
    clear: () => set({ active: false, ignoreTapUntil: 0, selectedIndices: [] }),
    isSelected: (index) => get().selectedIndices.includes(index),
    select: (index) =>
        set((state) => ({
            active: true,
            selectedIndices: uniqueSorted([...state.selectedIndices, index]),
        })),
    start: (index) =>
        set({ active: true, ignoreTapUntil: Date.now() + 700, selectedIndices: [index] }),
    toggle: (index) =>
        set((state) => {
            const selected = state.selectedIndices.includes(index)
                ? state.selectedIndices.filter((item) => item !== index)
                : [...state.selectedIndices, index]
            return {
                active: selected.length > 0,
                selectedIndices: uniqueSorted(selected),
            }
        }),
}))
