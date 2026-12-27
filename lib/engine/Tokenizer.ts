import { create } from 'zustand'

type TokenizerState = {
    tokenize: (text: string) => Promise<number[]>
    getTokenCount: (text: string, image_urls?: string[]) => Promise<number>
}

// Conservative fallback used now that the bundled local tokenizer is intentionally absent.
// UTF-8 bytes protect non-ASCII text while the word estimate protects short, dense prompts.
export const estimateTokenCount = (text: string) => {
    if (!text) return 0
    const utf8Bytes = new TextEncoder().encode(text).length
    const words = text.trim().split(/\s+/).filter(Boolean).length
    return Math.max(Math.ceil(utf8Bytes / 3), Math.ceil(words * 1.35))
}

export namespace Tokenizer {
    export const useTokenizerState = create<TokenizerState>()((set, get) => ({
        tokenize: async (text: string) => {
            return Array.from({ length: estimateTokenCount(text) }, (_, index) => index)
        },
        // name this for trace stack
        getTokenCount: async function getTokenCount(text: string, image_urls: string[] = []) {
            return estimateTokenCount(text) + image_urls.length * 512
        },
    }))

    export const getTokenizer = () => {
        return Tokenizer.useTokenizerState.getState().getTokenCount
    }

    export const useTokenizer = () => {
        return useTokenizerState((state) => state.getTokenCount)
    }
}
