import { localDownload } from '@vali98/react-native-fs'
import { reloadAppAsync } from 'expo'
import { randomUUID } from 'expo-crypto'
import { Directory, File, Paths } from 'expo-file-system'
import * as SecureStore from 'expo-secure-store'
import { backupDatabaseAsync, openDatabaseAsync } from 'expo-sqlite'
import { unzip, zip } from 'react-native-zip-archive'
import { z } from 'zod'

import { sqliteDB } from '@db'
import { Storage } from '@lib/enums/Storage'
import { useInference } from '@lib/state/Chat'
import { mmkv } from '@lib/storage/MMKV'
import { AppDirectory } from '@lib/utils/File'
import appConfig from 'app.config'

import { checkDatabaseCompatibility } from './compatibility'
import {
    splitPreferences,
    connectionCredentialIds,
    credentialStorageKey,
    preferencesSchema,
    readPreferences,
    writePreferences,
} from './preferences'

export type BackupOptions = {
    settings: boolean
    images: boolean
    attachments: boolean
    connections: boolean
    apiKeys: boolean
}

const manifestSchema = z.object({
    format: z.literal('chatterui-bb-backup'),
    version: z.literal(1),
    appVersion: z.string(),
    createdAt: z.string(),
    // Absent sections are left untouched on restore.
    sections: z.object({
        settings: z.boolean(),
        images: z.boolean(),
        attachments: z.boolean(),
        connections: z.boolean(),
        apiKeys: z.boolean(),
    }),
})
const credentialsSchema = z.record(z.string())

// Models are never backed up. Character pictures and backgrounds share the images option.
const mediaDirectories = [
    { name: 'characters', uri: AppDirectory.CharacterPath, option: 'images' },
    { name: 'appAssets', uri: AppDirectory.Assets, option: 'images' },
    { name: 'attachments', uri: AppDirectory.Attachments, option: 'attachments' },
] as const

/** Bytes each optional media section would add, for the export screen. */
export const mediaSizes = () => {
    const sizeOf = (uri: string) => {
        const directory = new Directory(uri)
        return directory.exists ? (directory.size ?? 0) : 0
    }
    return {
        images: sizeOf(AppDirectory.CharacterPath) + sizeOf(AppDirectory.Assets),
        attachments: sizeOf(AppDirectory.Attachments),
    }
}
const livePath = `${Paths.document.uri}SQLite/db.db`

const nativePath = (uri: string) => decodeURIComponent(uri.replace(/^file:\/\//, ''))

let busy = false
const guard = async <T>(run: () => Promise<T>) => {
    if (busy) throw new Error('A backup or restore is already running')
    if (useInference.getState().nowGenerating)
        throw new Error('Stop generating before backing up or restoring')
    busy = true
    try {
        return await run()
    } finally {
        busy = false
    }
}

const copyInto = async (source: Directory, destination: Directory) => {
    destination.create({ intermediates: true, idempotent: true })
    if (!source.exists) return
    for (const item of source.list())
        await item.copy(
            item instanceof Directory
                ? new Directory(destination, item.name)
                : new File(destination, item.name)
        )
}

export type BackupStage = 'preparing' | 'packing' | 'saving' | 'extracting' | 'validating'

/** Writes a zip with the database, preferences, media and (optionally) API keys. */
export const exportBackup = (options: BackupOptions, report: (stage: BackupStage) => void) =>
    guard(async () => {
        const root = new Directory(Paths.cache, `backup-${randomUUID()}`)
        try {
            const payload = new Directory(root, 'payload')
            payload.create({ intermediates: true })
            report('preparing')

            const destination = await openDatabaseAsync('database.sqlite', {}, payload.uri)
            try {
                await backupDatabaseAsync({ sourceDatabase: sqliteDB, destDatabase: destination })
                await destination.execAsync('PRAGMA journal_mode = DELETE; VACUUM;')
            } finally {
                await destination.closeAsync()
            }

            const preferences = readPreferences(mmkv)
            const { settings, connections } = splitPreferences(preferences)
            const exported = {
                ...(options.settings ? settings : {}),
                ...(options.connections && connections ? { [Storage.API]: connections } : {}),
            }
            new File(payload, 'preferences.json').write(JSON.stringify(exported))
            const sections = {
                ...options,
                apiKeys: options.connections && options.apiKeys,
            }
            if (sections.apiKeys) {
                const credentials: Record<string, string> = {}
                for (const id of connectionCredentialIds(preferences)) {
                    const key = await SecureStore.getItemAsync(credentialStorageKey(id))
                    if (key) credentials[id] = key
                }
                new File(payload, 'credentials.json').write(JSON.stringify(credentials))
            }
            for (const { name, uri, option } of mediaDirectories)
                if (options[option])
                    await copyInto(new Directory(uri), new Directory(payload, name))

            new File(payload, 'manifest.json').write(
                JSON.stringify({
                    format: 'chatterui-bb-backup',
                    version: 1,
                    appVersion: appConfig.expo.version,
                    createdAt: new Date().toISOString(),
                    sections: sections,
                })
            )

            report('packing')
            const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')
            const archive = new File(root, `ChatterUI-BB-backup-${stamp}.zip`)
            await zip(nativePath(payload.uri), nativePath(archive.uri))
            report('saving')
            await localDownload(nativePath(archive.uri))
        } finally {
            if (root.exists) root.delete()
        }
    })

const readJson = <T>(file: File, schema: z.ZodType<T>, label: string): T => {
    if (!file.exists) throw new Error(`Backup is missing ${label}`)
    return schema.parse(JSON.parse(file.textSync()))
}

/**
 * Validates the whole archive before touching live data, then swaps in the database,
 * preferences, media and credentials, and restarts. The previous database is kept as a
 * rollback copy until the swap finishes.
 */
export const restoreBackup = (uri: string, report: (stage: BackupStage) => void) =>
    guard(async () => {
        const root = new Directory(Paths.cache, `restore-${randomUUID()}`)
        const rollback = new File(Paths.cache, `restore-rollback-${Date.now()}.db`)
        let liveClosed = false
        const movedMedia: { live: Directory; aside: Directory }[] = []
        try {
            root.create({ intermediates: true })
            const archive = new File(root, 'backup.zip')
            new File(uri).copy(archive)
            const payload = new Directory(root, 'payload')
            payload.create()
            report('extracting')
            await unzip(nativePath(archive.uri), nativePath(payload.uri))

            report('validating')
            const manifest = readJson(
                new File(payload, 'manifest.json'),
                manifestSchema,
                'manifest'
            )
            const preferences = readJson(
                new File(payload, 'preferences.json'),
                preferencesSchema,
                'preferences'
            )
            const { sections } = manifest
            const credentials = sections.apiKeys
                ? readJson(new File(payload, 'credentials.json'), credentialsSchema, 'API keys')
                : {}
            const databaseFile = new File(payload, 'database.sqlite')
            if (!databaseFile.exists) throw new Error('Backup is missing the database')
            const staged = await openDatabaseAsync('database.sqlite', {}, payload.uri)
            try {
                const integrity = await staged.getFirstAsync<{ integrity_check: string }>(
                    'PRAGMA integrity_check'
                )
                if (integrity?.integrity_check !== 'ok')
                    throw new Error('Backup database failed its integrity check')
                const compatibility = await checkDatabaseCompatibility(staged)
                if (!compatibility.ok) throw new Error(compatibility.reason)
            } finally {
                await staged.closeAsync()
            }

            new File(livePath).copy(rollback)
            await sqliteDB.closeAsync()
            liveClosed = true
            new File(livePath).delete()
            databaseFile.copy(new File(livePath))

            for (const { name, uri: target, option } of mediaDirectories) {
                if (!sections[option]) continue
                const live = new Directory(target)
                if (live.exists) {
                    const aside = new Directory(root, `previous-${name}`)
                    live.move(aside)
                    movedMedia.push({ live: new Directory(target), aside: aside })
                }
                await copyInto(new Directory(payload, name), new Directory(target))
            }
            writePreferences(mmkv, preferences, {
                replaceSettings: sections.settings,
                connections: sections.connections,
            })
            for (const [id, key] of Object.entries(credentials))
                await SecureStore.setItemAsync(credentialStorageKey(id), key)
            rollback.delete()
            await reloadAppAsync()
        } catch (error) {
            for (const { live, aside } of movedMedia) {
                if (live.exists) live.delete()
                aside.move(live)
            }
            if (liveClosed && rollback.exists) {
                const live = new File(livePath)
                if (live.exists) live.delete()
                rollback.copy(live)
                await reloadAppAsync()
            }
            throw error
        } finally {
            if (root.exists) root.delete()
        }
    })
