import { mmkv } from '@lib/storage/MMKV'

// Variables for {{setvar}}/{{getvar}} (per chat) and {{setglobalvar}}/{{getglobalvar}}.
const GLOBAL_KEY = 'macro-variables-global'
const chatKey = (chatId: number) => `macro-variables-chat-${chatId}`

let activeChatId: number | undefined

export const setMacroVariableScope = (chatId?: number) => {
    activeChatId = chatId
}

const read = (key: string): Record<string, string> => {
    try {
        const parsed = JSON.parse(mmkv.getString(key) ?? '{}')
        return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {}
    } catch {
        return {}
    }
}

const write = (key: string, data: Record<string, string>) => mmkv.set(key, JSON.stringify(data))

const scopeKey = (global: boolean) =>
    global ? GLOBAL_KEY : activeChatId !== undefined ? chatKey(activeChatId) : undefined

// Without a loaded chat, local variables live only for the current macro pass.
const transientLocals: Record<string, string> = {}

export const MacroVariables = {
    get: (name: string, global = false) => {
        const key = scopeKey(global)
        return (key ? read(key) : transientLocals)[name] ?? ''
    },
    set: (name: string, value: string, global = false) => {
        const key = scopeKey(global)
        if (!key) {
            transientLocals[name] = value
            return
        }
        write(key, { ...read(key), [name]: value })
    },
    clearChat: (chatId: number) => mmkv.remove(chatKey(chatId)),
    get scopeId() {
        return activeChatId
    },
}
