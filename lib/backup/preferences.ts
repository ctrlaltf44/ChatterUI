import { z } from 'zod'

import { AppSettings, Global } from '@lib/constants/GlobalValues'
import { Storage } from '@lib/enums/Storage'

// MMKV has no type introspection, so each value is stored with the getter that read it.
const valueSchema = z.discriminatedUnion('type', [
    z.object({ type: z.literal('string'), value: z.string() }),
    z.object({ type: z.literal('boolean'), value: z.boolean() }),
    z.object({ type: z.literal('number'), value: z.number() }),
])
export const preferencesSchema = z.record(valueSchema)
export type Preferences = z.infer<typeof preferencesSchema>

export type PreferenceStorage = {
    getAllKeys: () => string[]
    getString: (key: string) => string | undefined
    getBoolean: (key: string) => boolean | undefined
    getNumber: (key: string) => number | undefined
    set: (key: string, value: string | boolean | number) => void
    clearAll: () => void
}

// Logs and caches are not worth carrying between devices.
const excludedKeys = new Set<string>([Storage.Logs])

// The app writes AppSettings and a couple of Global flags as booleans, thread count as a
// number, and everything else (persisted stores, macro variables) as JSON strings.
const booleanKeys = new Set<string>([
    ...Object.values(AppSettings),
    Global.InstallTextIntentDisable,
])
const numberKeys = new Set<string>([Global.CPUThreads])

const readValue = (storage: PreferenceStorage, key: string): Preferences[string] | undefined => {
    if (booleanKeys.has(key)) {
        const value = storage.getBoolean(key)
        return value === undefined ? undefined : { type: 'boolean', value: value }
    }
    if (numberKeys.has(key)) {
        const value = storage.getNumber(key)
        return value === undefined ? undefined : { type: 'number', value: value }
    }
    const value = storage.getString(key)
    return value === undefined ? undefined : { type: 'string', value: value }
}

export const readPreferences = (storage: PreferenceStorage): Preferences => {
    const result: Preferences = {}
    for (const key of storage.getAllKeys()) {
        if (excludedKeys.has(key)) continue
        const value = readValue(storage, key)
        if (value) result[key] = value
    }
    return result
}

/** Splits a snapshot into the connection list and everything else. */
export const splitPreferences = (values: Preferences) => {
    const { [Storage.API]: connections, ...settings } = values
    return { settings: settings, connections: connections }
}

/**
 * Plans the settings write for a restore. Settings replace every other key; the
 * connection list is kept unless the backup carries it.
 */
export const planPreferenceRestore = (
    values: Preferences,
    { replaceSettings, connections }: { replaceSettings: boolean; connections: boolean }
) => {
    const write: Record<string, string | boolean | number> = {}
    for (const [key, entry] of Object.entries(values)) {
        if (key === Storage.API ? !connections : !replaceSettings) continue
        write[key] = entry.value
    }
    return {
        values: write,
        clear: replaceSettings,
        keep: replaceSettings && !connections ? [Storage.API] : [],
    }
}

/** Applies a plan directly. The app applies it at startup via pendingRestoreFile. */
export const applyPreferenceRestore = (
    storage: PreferenceStorage,
    plan: ReturnType<typeof planPreferenceRestore>
) => {
    const kept = Object.fromEntries(
        plan.keep.flatMap((key) => {
            const value = storage.getString(key)
            return value === undefined ? [] : [[key, value]]
        })
    )
    if (plan.clear) storage.clearAll()
    for (const [key, value] of Object.entries({ ...plan.values, ...kept })) storage.set(key, value)
}

// API keys never live in MMKV (they are in SecureStore), so the snapshot is key-free by default.
export const credentialStorageKey = (id: string) => `api-credential-${id}`

/** credentialIds referenced by the saved connections. */
export const connectionCredentialIds = (values: Preferences): string[] => {
    const api = values[Storage.API]
    if (api?.type !== 'string') return []
    try {
        const envelope = JSON.parse(api.value)
        return (envelope?.state?.values ?? [])
            .map((connection: { credentialId?: unknown }) => connection.credentialId)
            .filter((id: unknown): id is string => typeof id === 'string' && !!id)
    } catch {
        return []
    }
}
