import { localDownload } from '@vali98/react-native-fs'
import { getDocumentAsync } from 'expo-document-picker'
import { Directory, File, Paths } from 'expo-file-system'
import * as LegacyFileSystem from 'expo-file-system/legacy'

import { sanitizeDownloadFilename } from './DownloadFilename'
import { Logger } from '../state/Logger'

export const AppDirectory = {
    ModelPath: `${Paths.document.uri}models/`,
    SessionPath: `${Paths.document.uri}session/`,
    CharacterPath: `${Paths.document.uri}characters/`,
    Assets: `${Paths.document.uri}appAssets/`,
    Attachments: `${Paths.document.uri}attachments/`,
}

export const MAX_IMPORT_BYTES = 25 * 1024 * 1024
export const IMPORT_TIMEOUT_MS = 30_000

export const assertImportSize = (size?: number | null, maxBytes = MAX_IMPORT_BYTES) => {
    if (typeof size === 'number' && size > maxBytes) {
        throw new Error(`File exceeds the ${Math.floor(maxBytes / 1024 / 1024)} MB import limit`)
    }
}

export const assertLocalImportFile = (path: string, maxBytes = MAX_IMPORT_BYTES) => {
    const info = new File(path).info()
    if (!info.exists) throw new Error('Selected file does not exist')
    if (!info.size) throw new Error('Selected file is empty')
    assertImportSize(info.size, maxBytes)
    return info
}

export const isPickerCacheCopy = (uri: string) =>
    uri.startsWith(`${Paths.cache.uri}DocumentPicker/`)

/** Deletes a document picker copy. Leaves files outside the picker cache alone. */
export const deletePickerCopy = (uri: string) => {
    try {
        if (!isPickerCacheCopy(uri)) return
        const file = new File(uri)
        if (file.exists) file.delete()
    } catch (error) {
        Logger.warn('Could not delete picker copy: ' + error)
    }
}

// Temp entries this app writes to the cache root. Nothing is mid-flight at launch.
const staleCachePrefixes = ['DocumentPicker', 'backup-', 'restore-', 'character-import-']

const ROLLBACK_KEEP_MS = 7 * 24 * 60 * 60 * 1000

// A recent rollback database, or a restore folder holding media moved aside, may be the
// only copy of the user's data if a restore died midway. Keep those.
const mayHoldRecoveryData = (entry: Directory | File) => {
    const rollback = entry.name.match(/^restore-rollback-(\d+)\.db$/)
    if (rollback) return Date.now() - Number(rollback[1]) < ROLLBACK_KEEP_MS
    return (
        entry instanceof Directory &&
        entry.name.startsWith('restore-') &&
        entry.list().some((child) => child.name.startsWith('previous-'))
    )
}

/** Clears picker copies and leftover backup/restore staging from earlier runs. */
export const sweepStaleCache = () => {
    try {
        for (const entry of Paths.cache.list()) {
            if (!staleCachePrefixes.some((prefix) => entry.name.startsWith(prefix))) continue
            try {
                if (mayHoldRecoveryData(entry)) {
                    Logger.warn(
                        `Keeping ${entry.name}: it may hold data from an interrupted restore`
                    )
                    continue
                }
                entry.delete()
            } catch (error) {
                Logger.warn(`Could not clear cache entry ${entry.name}: ${error}`)
            }
        }
    } catch (error) {
        Logger.warn('Cache sweep failed: ' + error)
    }
}

/** Streams a response to disk while enforcing the limit even when Content-Length is absent/wrong. */
export const writeResponseToFile = async (
    response: Response,
    path: string,
    maxBytes = MAX_IMPORT_BYTES
) => {
    const contentLength = Number(response.headers.get('content-length'))
    assertImportSize(Number.isFinite(contentLength) ? contentLength : undefined, maxBytes)

    const target = new File(path)
    if (target.exists) target.delete()

    // React Native's native fetch can expose arrayBuffer() without exposing a Web
    // ReadableStream. Keep the streaming path where available, but support native
    // responses instead of treating a valid download as bodyless.
    if (!response.body) {
        const bytes = new Uint8Array(await response.arrayBuffer())
        if (!bytes.byteLength) throw new Error('Downloaded file was empty')
        assertImportSize(bytes.byteLength, maxBytes)
        target.write(bytes)
        return bytes.byteLength
    }

    target.create()
    const reader = response.body.getReader()
    const writer = target.writableStream().getWriter()
    let total = 0
    try {
        while (true) {
            const { done, value } = await reader.read()
            if (done) break
            total += value.byteLength
            assertImportSize(total, maxBytes)
            await writer.write(value)
        }
        if (!total) throw new Error('Downloaded file was empty')
        await writer.close()
        return total
    } catch (error) {
        await reader.cancel().catch(() => undefined)
        await writer.abort(error).catch(() => undefined)
        if (target.exists) target.delete()
        throw error
    } finally {
        reader.releaseLock()
        writer.releaseLock()
    }
}

export const withTimeout = async <T>(promise: Promise<T>, timeoutMs = IMPORT_TIMEOUT_MS) => {
    let timeout: ReturnType<typeof setTimeout> | undefined
    try {
        return await Promise.race([
            promise,
            new Promise<T>((_, reject) => {
                timeout = setTimeout(() => reject(new Error('Import timed out')), timeoutMs)
            }),
        ])
    } finally {
        if (timeout) clearTimeout(timeout)
    }
}

const saveDownloadFile = async (data: string, filename: string, encoding: 'base64' | 'utf8') => {
    const safeFilename = sanitizeDownloadFilename(filename)
    const cacheFile = new File(Paths.cache, safeFilename)

    try {
        cacheFile.write(data, { encoding })
        const cachePath = decodeURIComponent(cacheFile.uri.replace(/^file:\/\//, ''))
        await localDownload(cachePath)
        return safeFilename
    } finally {
        if (cacheFile.exists) cacheFile.delete()
    }
}

export namespace FileUtils {
    export const getDocumentDir = (dir: string) => {
        return `${Paths.document.uri}${dir}`
    }

    export const getCacheDir = (dir: string) => {
        return `${Paths.cache.uri}${dir}`
    }

    /**
     *
     * @param data string data of file
     * @param filename filename to be written, include extension
     * @param encoding encoding of file
     */
    export const saveStringToDownload = async (
        data: string,
        filename: string,
        encoding: 'base64' | `utf8`
    ) => {
        return await saveDownloadFile(data, filename, encoding)
    }

    export const pickText = async (params: { type?: string } = {}): Promise<PickerResult> => {
        return pickFile(async (file) => {
            return await file.text()
        }, params)
    }

    export const pickBase64 = async (params: { type?: string } = {}): Promise<PickerResult> => {
        return pickFile(async (file) => {
            return await file.base64()
        }, params)
    }

    export const pickJSON = async (params: { type?: string } = {}): Promise<PickerResult> => {
        const result = await pickText(params)
        if (!result.success) return result
        try {
            return { success: true, data: JSON.parse(result.data) }
        } catch {
            return { success: false }
        }
    }

    const pickFile = async (
        fileReader: (file: File) => Promise<string>,
        { type = '*/*' }: { type?: string } = {}
    ): Promise<PickerResult> => {
        const result = await getDocumentAsync({ type: type })
        if (result.canceled) {
            return { success: false }
        }
        const [asset] = result.assets
        assertImportSize(asset.size)
        const file = new File(asset.uri)
        assertLocalImportFile(asset.uri)
        const data = await withTimeout(fileReader(file))
        if (!data) {
            return { success: false }
        }
        return { success: true, data: data }
    }
}

export const saveStringToDownload = saveDownloadFile

type PickerResult = { success: false } | { success: true; data: string }

type JSONPickerResult = { success: false } | { success: true; data: any }

/**@deprecated */
export const pickJSONDocument = async (): Promise<JSONPickerResult> => {
    const result = await pickStringDocument({ type: 'application/json' })
    if (!result.success) return result
    try {
        const jsonData = JSON.parse(result.data)
        return { success: true, data: jsonData }
    } catch {
        return { success: false }
    }
}

/**@deprecated */
export const pickStringDocument = async ({
    encoding = 'utf8',
    type = '*/*',
}: {
    encoding?: 'utf8' | 'base64'
    type?: string
} = {}): Promise<PickerResult> => {
    const result = await getDocumentAsync({ type: type })
    if (result.canceled) {
        return { success: false }
    }
    const asset = result.assets[0]
    assertImportSize(asset.size)
    const file = new File(asset.uri)
    assertLocalImportFile(asset.uri)
    let data = ''
    if (encoding === 'utf8') data = await withTimeout(file.text())
    else data = await withTimeout(file.base64())

    if (!data) {
        return { success: false }
    }
    return { success: true, data: data }
}

const gb = 1000 ** 3
const mb = 1000 ** 2

/**
 * Gets a human friendly version of file size
 * @param size size in bytes
 * @returns string containing readable file size
 */
export const readableFileSize = (size: number) => {
    if (size < gb) {
        const sizeInMB = size / mb
        return `${sizeInMB.toFixed(2)} MB`
    } else {
        const sizeInGB = size / gb
        return `${sizeInGB.toFixed(2)} GB`
    }
}

export const listFiles = (path: string) => {
    return new Directory(path)
        .listAsRecords()
        .filter((item) => !item.isDirectory)
        .map((item) => {
            const uri = item.uri.endsWith('/') ? item.uri.slice(0, -1) : item.uri
            return uri.slice(uri.lastIndexOf('/') + 1)
        })
        .filter((item): item is string => !!item)
}

export const fileExists = (path: string) => {
    return new File(path).exists
}

export const directoryExists = (path: string) => {
    return new Directory(path).exists
}

export const copyFile = async ({ from, to }: { from: string; to: string }) => {
    try {
        new File(from).copy(new File(to))
        return true
    } catch (e) {
        Logger.error('Failed to copy: ' + e)
        return false
    }
}

export const deleteFile = (path: string) => {
    try {
        const file = new File(path)
        if (file.exists) file.delete()
        return true
    } catch (e) {
        Logger.error('Failed to delete: ' + e)
        return false
    }
}

export const readBase64Async = async (path: string) => {
    if (path.startsWith('content://')) {
        return await withTimeout(
            LegacyFileSystem.StorageAccessFramework.readAsStringAsync(path, {
                encoding: LegacyFileSystem.EncodingType.Base64,
            })
        )
    }
    return await new File(path).base64()
}

export const readStringAsync = async (path: string) => {
    return await new File(path).text()
}

/** Reads a bounded local text file incrementally and cancels the reader on timeout. */
export const readImportText = async (
    path: string,
    maxBytes = MAX_IMPORT_BYTES,
    timeoutMs = IMPORT_TIMEOUT_MS
) => {
    assertLocalImportFile(path, maxBytes)
    if (path.startsWith('content://')) {
        return await withTimeout(
            LegacyFileSystem.StorageAccessFramework.readAsStringAsync(path),
            timeoutMs
        )
    }
    const reader = new File(path).readableStream().getReader()
    const decoder = new TextDecoder()
    let total = 0
    let timer: ReturnType<typeof setTimeout> | undefined
    try {
        return await Promise.race([
            (async () => {
                let text = ''
                while (true) {
                    const { done, value } = await reader.read()
                    if (done) break
                    total += value.byteLength
                    assertImportSize(total, maxBytes)
                    text += decoder.decode(value, { stream: true })
                }
                text += decoder.decode()
                if (!text) throw new Error('Selected file is empty')
                return text
            })(),
            new Promise<string>((_, reject) => {
                timer = setTimeout(() => {
                    void reader.cancel('Import timed out')
                    reject(new Error('Import timed out'))
                }, timeoutMs)
            }),
        ])
    } finally {
        if (timer) clearTimeout(timer)
        reader.releaseLock()
    }
}

export const writeBase64File = async (path: string, content: string) => {
    return await new File(path).write(content, { encoding: 'base64' })
}

export const writeBytesFile = async (path: string, content: Uint8Array) => {
    return await new File(path).write(content)
}

export const fileInfo = (path: string) => {
    return new File(path).info()
}

export const makeDirectory = async (path: string) => {
    new Directory(path).create({ idempotent: true })
}
