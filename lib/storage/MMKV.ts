import { File, Paths } from 'expo-file-system'
import { createMMKV } from 'react-native-mmkv'
import { createJSONStorage, StateStorage } from 'zustand/middleware'

export const mmkv = createMMKV()

// A restore stages settings here and restarts. Applying them before any store module
// loads keeps in-memory stores from writing their old values over the restored ones.
export const pendingRestoreFile = () => new File(Paths.document, 'pending-restore-settings.json')
try {
    const pending = pendingRestoreFile()
    if (pending.exists) {
        const { values, clear, keep } = JSON.parse(pending.textSync()) as {
            values: Record<string, string | boolean | number>
            clear: boolean
            keep: string[]
        }
        const kept = Object.fromEntries(
            keep.flatMap((key) => {
                const value = mmkv.getString(key)
                return value === undefined ? [] : [[key, value]]
            })
        )
        if (clear) mmkv.clearAll()
        for (const [key, value] of Object.entries({ ...values, ...kept })) mmkv.set(key, value)
        pending.delete()
    }
} catch (error) {
    console.error('Failed to apply restored settings', error)
}

export const mmkvStorage: StateStorage = {
    setItem: (name, value) => {
        return mmkv.set(name, value)
    },
    getItem: (name) => {
        const value = mmkv.getString(name)
        return value ?? null
    },
    removeItem: (name) => {
        return mmkv.remove(name)
    },
}

export const createMMKVStorage = () => {
    return createJSONStorage(() => mmkvStorage)
}
