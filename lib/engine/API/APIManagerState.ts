import { randomUUID } from 'expo-crypto'
import * as SecureStore from 'expo-secure-store'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'
import { useShallow } from 'zustand/react/shallow'

import { Storage } from '@lib/enums/Storage'
import { Logger } from '@lib/state/Logger'
import { createMMKVStorage } from '@lib/storage/MMKV'

import { APIConfiguration, APIValues } from './APIBuilder.types'
import { defaultTemplates } from './DefaultAPI'

export interface APIManagerValue extends APIValues {
    active: boolean
    friendlyName: string
    credentialId?: string
}

type APIStateProps = {
    activeIndex: number
    values: APIManagerValue[]
    customTemplates: APIConfiguration[]
    addValue: (template: APIManagerValue) => boolean
    addTemplate: (values: APIConfiguration) => void
    removeValue: (index: number) => void
    removeTemplate: (index: number) => void
    editValue: (value: APIManagerValue, index: number) => boolean
    getTemplates: () => APIConfiguration[]
    hydrateCredentials: () => Promise<void>
}

const parseAPIEndpoint = (value?: string) => {
    if (!value || value.length > 2048 || /[\u0000-\u0020\u007f]/.test(value)) return undefined
    try {
        const url = new URL(value)
        if (url.username || url.password) return undefined
        // Require an explicit authority and reject lookalike/trailing-dot forms.
        if (!url.hostname || url.hostname.endsWith('.')) return undefined
        return url
    } catch {
        return undefined
    }
}

const isLoopbackHTTP = (value?: string) => {
    const url = parseAPIEndpoint(value)
    if (!url || url.protocol !== 'http:') return false
    const hostname = url.hostname.toLowerCase()
    return (
        hostname === 'localhost' ||
        hostname === '127.0.0.1' ||
        hostname === '[::1]' ||
        hostname === '10.0.2.2'
    )
}

// Plain HTTP is allowed for any host: self-hosted backends (KoboldCPP, llama.cpp,
// Ollama) are usually reached over LAN or VPN without TLS.
export const isAllowedAPIEndpoint = (value?: string) => {
    const url = parseAPIEndpoint(value)
    return url?.protocol === 'https:' || url?.protocol === 'http:'
}

export const canSendAPICredentials = (...endpoints: (string | undefined)[]) =>
    endpoints.filter(Boolean).every((value) => isAllowedAPIEndpoint(value))

// True when a key would travel unencrypted to a non-loopback host.
export const isInsecureCredentialEndpoint = (...endpoints: (string | undefined)[]) =>
    endpoints
        .filter(Boolean)
        .some((value) => parseAPIEndpoint(value)?.protocol === 'http:' && !isLoopbackHTTP(value))

// Templates without a model list (KoboldCPP, Horde) ship placeholder model URLs
// like '127.0.0.1'. Those are never fetched, so they must not block saving.
const getTemplate = (name: string) =>
    [...defaultTemplates, ...APIManager.useConnectionsStore.getState().customTemplates].find(
        (item) => item.name === name
    )

const usedEndpoints = (value: APIValues) => {
    const template = [
        ...defaultTemplates,
        ...APIManager.useConnectionsStore.getState().customTemplates,
    ].find((item) => item.name === value.configName)
    return template && !template.features.useModel
        ? [value.endpoint]
        : [value.endpoint, value.modelEndpoint]
}

// Friends often share only the base URL (e.g. a tunnel link). Fill in the
// KoboldCPP streaming path so it does not 404.
const KOBOLD_STREAM_PATH = '/api/extra/generate/stream'
// React Native's URL polyfill has no setters, so rewrite the path with a regex.
export const normalizeEndpoint = <T extends APIValues>(value: T): T => {
    let endpoint = value.endpoint?.trim() ?? ''
    // Bare host like "192.168.1.5:5001" or "abc.trycloudflare.com"
    if (endpoint && !/^[a-z][a-z\d+\-.]*:\/\//i.test(endpoint)) {
        const isLocal = /^(localhost|127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(
            endpoint
        )
        endpoint = (isLocal ? 'http://' : 'https://') + endpoint
    }
    const match = endpoint.match(/^(https?:\/\/[^/?#]+)(\/[^?#]*)?(.*)$/i)
    if (match) {
        const [, origin, rawPath = '', rest] = match
        const path = rawPath.replace(/\/+$/, '')
        if (value.configName === 'KoboldCPP') {
            if (['', '/api', '/api/v1', '/api/extra', '/v1'].includes(path))
                endpoint = origin + KOBOLD_STREAM_PATH + rest
        } else if (value.configName === 'KoboldCPP (Chat)' && ['', '/api'].includes(path)) {
            endpoint = origin + '/v1/chat/completions' + rest
        } else if (/\/v1$/.test(path)) {
            // OpenAI-style base URL like https://host/v1: add the completion route.
            const template = getTemplate(value.configName)
            const route =
                template?.request.completionType.type === 'chatCompletions'
                    ? '/chat/completions'
                    : template?.payload.type === 'openai'
                      ? '/completions'
                      : ''
            if (route) endpoint = origin + path + route + rest
        }
    }
    return { ...value, endpoint }
}

const validateValue = (value: APIValues) => {
    if (!value.endpoint) {
        Logger.errorToast('Completion URL is empty')
        return false
    }
    const bad = usedEndpoints(value)
        .filter(Boolean)
        .find((item) => !isAllowedAPIEndpoint(item))
    if (bad) {
        Logger.errorToast(`Not a valid URL: ${bad}`)
        return false
    }
    return true
}

const warnInsecureCredential = (value: APIManagerValue) => {
    if (value.key && isInsecureCredentialEndpoint(...usedEndpoints(value)))
        Logger.warnToast('API key is sent unencrypted over HTTP')
}

const removePersistedKeys = (values: APIManagerValue[] = []) =>
    values.map((value) => ({ ...value, key: '' }))

const credentialStorageKey = (id: string) => `api-credential-${id}`

const persistCredential = (value: APIManagerValue) => {
    if (!value.credentialId) return
    const operation = value.key
        ? SecureStore.setItemAsync(credentialStorageKey(value.credentialId), value.key)
        : SecureStore.deleteItemAsync(credentialStorageKey(value.credentialId))
    void operation.catch(() => Logger.errorToast('Could not securely save API key'))
}

const deleteCredential = (value?: APIManagerValue) => {
    if (!value?.credentialId) return
    void SecureStore.deleteItemAsync(credentialStorageKey(value.credentialId)).catch(() =>
        Logger.error('Could not delete stored API key')
    )
}

export namespace APIManager {
    export const useConnectionsStore = create<APIStateProps>()(
        persist(
            (set, get) => ({
                activeIndex: -1,
                values: [],
                customTemplates: [],
                addValue: (rawValue) => {
                    const value = normalizeEndpoint(rawValue)
                    if (!validateValue(value)) return false
                    warnInsecureCredential(value)
                    const values = [...get().values]
                    values.forEach((item) => (item.active = false))
                    const storedValue = {
                        ...value,
                        credentialId: value.credentialId ?? randomUUID(),
                    }
                    values.push(storedValue)
                    set({
                        values: values,
                        activeIndex: values.length - 1,
                    })
                    persistCredential(storedValue)
                    return true
                },

                addTemplate: (template) => {
                    const templates = get().getTemplates()
                    if (templates.some((item) => item.name === template.name)) {
                        const newName = generateUniqueName(
                            template.name,
                            templates.map((item) => item.name)
                        )
                        Logger.info(`Name exists, renaming to: ${newName}`)
                        template.name = newName
                    }
                    const output = verifyJSON(template, defaultTemplates[0])
                    set((state) => ({
                        customTemplates: [...state.customTemplates, output],
                    }))
                },
                removeValue: (index) => {
                    const values = [...get().values]
                    let activeIndex = get().activeIndex
                    if (index === activeIndex) {
                        activeIndex = -1
                    } else if (index < activeIndex) {
                        // Entries after the removed one shift up by one.
                        activeIndex -= 1
                    }
                    const [removedValue] = values.splice(index, 1)
                    set({ values: values, activeIndex: activeIndex })
                    deleteCredential(removedValue)
                },
                removeTemplate: (index) => {
                    const templates = get().customTemplates
                    templates.splice(index, 1)
                    set((state) => ({ customTemplates: [...templates] }))
                },
                editValue: (rawValue, index) => {
                    const newValue = normalizeEndpoint(rawValue)
                    if (!validateValue(newValue)) return false
                    warnInsecureCredential(newValue)
                    const values = [...get().values]
                    const oldValue = values[index]
                    const storedValue = {
                        ...newValue,
                        credentialId:
                            newValue.credentialId ?? oldValue.credentialId ?? randomUUID(),
                    }
                    values[index] = storedValue
                    let active = {}
                    if (newValue.active && !oldValue.active) {
                        values.forEach((item, newindex) => {
                            item.active = newindex === index
                        })
                        active = { activeIndex: index }
                    }
                    if (!newValue.active && oldValue.active) {
                        active = { activeIndex: -1 }
                    }
                    set({ values: values, ...active })
                    persistCredential(storedValue)
                    return true
                },
                getTemplates: () => {
                    return [...defaultTemplates, ...get().customTemplates]
                },
                hydrateCredentials: async () => {
                    const values = get().values
                    const hydratedValues = await Promise.all(
                        values.map(async (value) => {
                            const credentialId = value.credentialId ?? randomUUID()
                            try {
                                const storedKey = await SecureStore.getItemAsync(
                                    credentialStorageKey(credentialId)
                                )
                                const key = storedKey ?? value.key
                                if (!storedKey && key) {
                                    await SecureStore.setItemAsync(
                                        credentialStorageKey(credentialId),
                                        key
                                    )
                                }
                                return { ...value, credentialId, key }
                            } catch {
                                Logger.error('Could not load securely stored API key')
                                return { ...value, credentialId }
                            }
                        })
                    )
                    set({ values: hydratedValues })
                },
            }),
            {
                name: Storage.API,
                storage: createMMKVStorage(),
                version: 3,
                // Connection metadata stays in MMKV. Credentials are persisted
                // separately through the platform Keychain/Keystore.
                partialize: (state) => ({
                    ...state,
                    values: removePersistedKeys(state.values),
                }),
                // Hydration migrates any legacy plaintext credential into SecureStore;
                // partialize then removes it from the MMKV snapshot.
                migrate: (persistedState: any) => persistedState,
                // Repair an activeIndex left out of range by older delete logic.
                merge: (persisted: any, current) => {
                    const merged = { ...current, ...(persisted ?? {}) }
                    const values: APIManagerValue[] = merged.values ?? []
                    if (
                        merged.activeIndex >= values.length ||
                        !values[merged.activeIndex]?.active
                    ) {
                        merged.activeIndex = values.findIndex((item) => item.active)
                    }
                    return merged
                },
            }
        )
    )

    export function useActiveValueTemplate() {
        const { activeIndex, values, getTemplates } = useConnectionsStore(
            useShallow((store) => ({
                activeIndex: store.activeIndex,
                values: store.values,
                getTemplates: store.getTemplates,
            }))
        )

        const storedValue: APIManagerValue | undefined = values[activeIndex]
        // Defense in depth for legacy/imported state: never expose a credential to an
        // HTTP request builder, even if it bypassed the connection editor.
        const normalizedValue = storedValue && normalizeEndpoint(storedValue)
        const apiValue =
            normalizedValue && !canSendAPICredentials(...usedEndpoints(normalizedValue))
                ? { ...normalizedValue, key: '' }
                : normalizedValue
        const apiConfig = getTemplates().find((item) => item.name === apiValue?.configName)

        return { apiValue, apiConfig }
    }
}

// recursively fill json in case it is incorrect
const verifyJSON = (source: any, target: any): any => {
    const fillFields = (sourceObj: any, targetObj: any): any => {
        if (typeof sourceObj !== 'object' || sourceObj === null) {
            sourceObj = Array.isArray(targetObj) ? [] : {}
        }
        for (const key of Object.keys(targetObj)) {
            if (key === 'samplerFields') continue
            if (!(key in sourceObj)) {
                sourceObj[key] = targetObj[key]
            } else if (typeof targetObj[key] === 'object' && targetObj[key] !== null) {
                sourceObj[key] = fillFields(sourceObj[key], targetObj[key])
            }
        }
        return sourceObj
    }
    return fillFields(source, target)
}

function generateUniqueName(baseName: string, names: string[]) {
    const regex = new RegExp(`^${baseName}\\s\\((\\d+)\\)$`)
    const existingNumbers = names
        .map((item) => {
            const match = item.match(regex)
            return match ? parseInt(match[1], 10) : null
        })
        .filter((num) => num !== null)
    const nextNumber = existingNumbers.length > 0 ? Math.max(...existingNumbers) + 1 : 1
    return `${baseName} (${nextNumber})`
}
