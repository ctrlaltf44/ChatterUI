import { create } from 'zustand'

type MediaViewerState = {
    uri?: string
    label?: string
    show: (uri: string, label?: string) => void
    hide: () => void
}

export const useMediaViewerStore = create<MediaViewerState>()((set) => ({
    uri: undefined,
    label: undefined,
    show: (uri, label) => set({ uri: uri, label: label }),
    hide: () => set({ uri: undefined, label: undefined }),
}))
