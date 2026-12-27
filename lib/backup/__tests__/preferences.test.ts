import { AppSettings, Global } from '@lib/constants/GlobalValues'
import { Storage } from '@lib/enums/Storage'

import {
    applyPreferenceRestore,
    connectionCredentialIds,
    planPreferenceRestore,
    readPreferences,
} from '../preferences'

const memoryStorage = (initial: Record<string, string | boolean | number>) => {
    const data = new Map(Object.entries(initial))
    return {
        data: data,
        getAllKeys: () => [...data.keys()],
        getString: (key: string) => {
            const value = data.get(key)
            return value === undefined ? undefined : String(value)
        },
        getBoolean: (key: string) => {
            const value = data.get(key)
            return typeof value === 'boolean' ? value : undefined
        },
        getNumber: (key: string) => {
            const value = data.get(key)
            return typeof value === 'number' ? value : undefined
        },
        set: (key: string, value: string | boolean | number) => void data.set(key, value),
        clearAll: () => data.clear(),
    }
}

describe('backup preferences', () => {
    test('round-trips booleans, numbers and strings, and skips logs', () => {
        const source = memoryStorage({
            [AppSettings.DarkMode]: false,
            [Global.CPUThreads]: 6,
            [Storage.LorebookSettings]: '{"state":{"scanDepth":3}}',
            [Storage.Logs]: '{"huge":true}',
        })
        const snapshot = readPreferences(source)
        expect(snapshot[Storage.Logs]).toBeUndefined()

        const target = memoryStorage({ leftover: 'x' })
        applyPreferenceRestore(
            target,
            planPreferenceRestore(JSON.parse(JSON.stringify(snapshot)), {
                replaceSettings: true,
                connections: true,
            })
        )
        expect(Object.fromEntries(target.data)).toEqual({
            [AppSettings.DarkMode]: false,
            [Global.CPUThreads]: 6,
            [Storage.LorebookSettings]: '{"state":{"scanDepth":3}}',
        })
    })

    test('restoring settings only keeps the existing connection list', () => {
        const snapshot = readPreferences(
            memoryStorage({ [AppSettings.DarkMode]: true, [Storage.API]: '{"new":1}' })
        )
        const target = memoryStorage({ [Storage.API]: '{"mine":1}', other: 'x' })
        applyPreferenceRestore(
            target,
            planPreferenceRestore(snapshot, { replaceSettings: true, connections: false })
        )
        expect(Object.fromEntries(target.data)).toEqual({
            [AppSettings.DarkMode]: true,
            [Storage.API]: '{"mine":1}',
        })
    })

    test('finds credential ids in the connections store', () => {
        const api = JSON.stringify({ state: { values: [{ credentialId: 'a' }, { key: '' }] } })
        expect(connectionCredentialIds({ [Storage.API]: { type: 'string', value: api } })).toEqual([
            'a',
        ])
    })
})
