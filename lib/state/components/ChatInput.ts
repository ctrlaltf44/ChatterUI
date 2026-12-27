import { create } from 'zustand'

type ChatInputTextStoreProps = {
    text: string
    impersonationOriginalText?: string
    impersonationOutline?: string
    setText: (text: string) => void
    startImpersonation: () => string
    cancelImpersonation: () => void
    clearImpersonation: () => void
}

export const useChatInputTextStore = create<ChatInputTextStoreProps>()((set, get) => ({
    text: '',
    setText: (text) => set({ text }),
    startImpersonation: () => {
        const state = get()
        const outline = state.impersonationOutline ?? state.text
        set({
            impersonationOriginalText: state.impersonationOriginalText ?? state.text,
            impersonationOutline: outline,
        })
        return outline
    },
    cancelImpersonation: () => {
        const originalText = get().impersonationOriginalText ?? ''
        set({
            text: originalText,
            impersonationOriginalText: undefined,
            impersonationOutline: undefined,
        })
    },
    clearImpersonation: () =>
        set({
            impersonationOriginalText: undefined,
            impersonationOutline: undefined,
        }),
}))
