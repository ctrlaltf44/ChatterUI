import { localDownload } from '@vali98/react-native-fs'
import { getDocumentAsync } from 'expo-document-picker'
import { File, Paths } from 'expo-file-system'
import { openDatabaseAsync } from 'expo-sqlite'
import React from 'react'
import { Text, View } from 'react-native'

import ThemedButton from '@components/buttons/ThemedButton'
import SectionTitle from '@components/text/SectionTitle'
import Alert from '@components/views/Alert'
import { sqliteDB } from '@db'
import { checkDatabaseCompatibility } from '@lib/backup/compatibility'
import { finishRestore } from '@lib/backup/finishRestore'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'
import { assertLocalImportFile, copyFile, deleteFile, deletePickerCopy } from '@lib/utils/File'
import appConfig from 'app.config'

const appVersion = appConfig.expo.version

const dbPath = Paths.document.uri + '/SQLite/db.db'
const MAX_DATABASE_RESTORE_BYTES = 2 * 1024 * 1024 * 1024

const exportDB = async (notify: boolean = true) => {
    try {
        await localDownload(dbPath.replace('file://', ''))
        if (notify) Logger.infoToast('Download Successful!')
    } catch (error) {
        Logger.errorToast('Failed to copy database: ' + error)
        throw error
    }
}

const importDB = async (uri: string, name: string) => {
    const copyDB = async () => {
        const stagedName = `restore-${Date.now()}.db`
        const stagedPath = `${Paths.cache.uri}${stagedName}`
        const rollbackPath = `${Paths.cache.uri}restore-rollback-${Date.now()}.db`
        let liveClosed = false
        let rollbackReady = false
        try {
            assertLocalImportFile(uri, MAX_DATABASE_RESTORE_BYTES)
            if (!(await copyFile({ from: uri, to: stagedPath }))) {
                throw new Error('Could not stage selected database')
            }

            assertLocalImportFile(stagedPath, MAX_DATABASE_RESTORE_BYTES)
            const stagedFile = new File(stagedPath)
            const handle = stagedFile.open()
            let header: Uint8Array
            try {
                header = handle.readBytes(16)
            } finally {
                handle.close()
            }
            const signature = String.fromCharCode(...header)
            if (signature !== 'SQLite format 3\u0000') throw new Error('Not a SQLite database')

            const staged = await openDatabaseAsync(stagedName, {}, Paths.cache.uri)
            try {
                const result = await staged.getFirstAsync<{ integrity_check: string }>(
                    'PRAGMA integrity_check'
                )
                if (result?.integrity_check !== 'ok') {
                    throw new Error(
                        `Integrity check failed: ${result?.integrity_check ?? 'unknown'}`
                    )
                }
                const compatibility = await checkDatabaseCompatibility(staged)
                if (!compatibility.ok) {
                    Logger.errorToast(compatibility.reason)
                    throw new Error(compatibility.reason)
                }
            } finally {
                await staged.closeAsync()
            }

            // Keep both a user-visible backup and a local rollback copy before touching the live DB.
            await exportDB(false)
            if (!(await copyFile({ from: dbPath, to: rollbackPath }))) {
                throw new Error('Could not create restore rollback copy')
            }
            rollbackReady = true
            await sqliteDB.closeAsync()
            liveClosed = true
            await deleteFile(dbPath)
            if (!(await copyFile({ from: stagedPath, to: dbPath }))) {
                throw new Error('Could not install restored database')
            }
            finishRestore()
        } catch (error) {
            let preserved = !liveClosed
            if (liveClosed && rollbackReady) {
                await deleteFile(dbPath)
                preserved = await copyFile({ from: rollbackPath, to: dbPath })
            }
            Logger.errorToast(
                preserved
                    ? 'Database import failed; existing data was preserved'
                    : 'Database import failed and rollback failed; restart the app before continuing'
            )
            Logger.error('Database restore failed: ' + error)
            if (liveClosed)
                finishRestore(
                    preserved
                        ? 'Database import failed.'
                        : 'Database import failed and rollback failed.'
                )
        } finally {
            await deleteFile(stagedPath)
            deletePickerCopy(uri)
            // Keep rollback until successful restart is requested; it is cheap recovery insurance.
            if (!liveClosed) await deleteFile(rollbackPath)
        }
    }

    const dbAppVersion = name.split('-')?.[0]
    if (dbAppVersion !== appVersion) {
        Alert.alert({
            title: `WARNING: Different Version`,
            description: `The imported database file has a different app version (${dbAppVersion}) to installed version (${appVersion}).\n\nImporting this database may break or corrupt the database. It is recommended to use the same app version.`,
            buttons: [
                { label: 'Cancel' },
                { label: 'Import Anyways', onPress: copyDB, type: 'warning' },
            ],
        })
    } else copyDB()
}

const DatabaseSettings = () => {
    const { color, spacing } = Theme.useTheme()
    return (
        <View style={{ rowGap: 8 }}>
            <SectionTitle>Data</SectionTitle>

            <Text
                style={{
                    color: color.text._500,
                    paddingBottom: spacing.xs,
                    marginBottom: spacing.m,
                }}>
                WARNING: ensure imported database is from the same app version!
            </Text>
            <ThemedButton
                label="Export Database"
                variant="secondary"
                onPress={() => {
                    Alert.alert({
                        title: `Export Database`,
                        description: `Are you sure you want to export the database file?\n\nIt will automatically be downloaded to Downloads`,
                        buttons: [
                            { label: 'Cancel' },
                            { label: 'Export Database', onPress: exportDB },
                        ],
                    })
                }}
            />

            <ThemedButton
                label="Import Database"
                variant="secondary"
                onPress={async () => {
                    getDocumentAsync({
                        type: [
                            'application/vnd.sqlite3',
                            'application/x-sqlite3',
                            'application/octet-stream',
                        ],
                        copyToCacheDirectory: true,
                    }).then(async (result) => {
                        if (result.canceled) return
                        Alert.alert({
                            title: `Import Database`,
                            description: `Are you sure you want to import this database? This may will destroy the current database!\n\nA backup will automatically be downloaded.\n\nApp will restart automatically`,
                            buttons: [
                                { label: 'Cancel' },
                                {
                                    label: 'Import',
                                    onPress: () =>
                                        importDB(result.assets[0].uri, result.assets[0].name),
                                    type: 'warning',
                                },
                            ],
                        })
                    })
                }}
            />
        </View>
    )
}

export default DatabaseSettings
