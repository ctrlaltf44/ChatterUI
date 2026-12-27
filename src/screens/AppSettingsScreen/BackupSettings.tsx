import { getDocumentAsync } from 'expo-document-picker'
import { useState } from 'react'
import { Text, View } from 'react-native'

import ThemedButton from '@components/buttons/ThemedButton'
import ThemedSwitch from '@components/input/ThemedSwitch'
import SectionTitle from '@components/text/SectionTitle'
import Alert from '@components/views/Alert'
import {
    BackupOptions,
    BackupStage,
    exportBackup,
    mediaSizes,
    restoreBackup,
} from '@lib/backup/actions'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'

const stageLabel: Record<BackupStage, string> = {
    preparing: 'Copying data...',
    packing: 'Compressing...',
    saving: 'Saving to Downloads...',
    extracting: 'Extracting...',
    validating: 'Checking backup...',
}

const formatSize = (bytes: number) =>
    bytes >= 1024 * 1024 * 1024
        ? `${(bytes / 1024 / 1024 / 1024).toFixed(1)} GB`
        : bytes >= 1024 * 1024
          ? `${(bytes / 1024 / 1024).toFixed(1)} MB`
          : `${Math.max(1, Math.round(bytes / 1024))} KB`

const BackupSettings = () => {
    const { color } = Theme.useTheme()
    const [options, setOptions] = useState<BackupOptions>({
        settings: true,
        images: true,
        attachments: true,
        connections: true,
        apiKeys: false,
    })
    const [sizes] = useState(() => {
        try {
            return mediaSizes()
        } catch {
            return undefined
        }
    })
    const [stage, setStage] = useState<BackupStage>()
    const set = (changes: Partial<BackupOptions>) => setOptions({ ...options, ...changes })

    const run = async (task: () => Promise<void>, success?: string) => {
        try {
            await task()
            if (success) Logger.infoToast(success)
        } catch (error) {
            Logger.errorToast(error instanceof Error ? error.message : String(error))
        } finally {
            setStage(undefined)
        }
    }

    const startExport = () => {
        const doExport = () =>
            run(() => exportBackup(options, setStage), 'Backup saved to Downloads')
        if (!options.connections) return doExport()
        Alert.alert({
            title: options.apiKeys ? 'Export API keys?' : 'Export API connections?',
            description: options.apiKeys
                ? 'The backup will contain your API keys in plain text. Anyone with the file can use them.'
                : 'The backup will include your API connection list (URLs, models and settings). API keys are not included.',
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Export',
                    type: options.apiKeys ? 'warning' : undefined,
                    onPress: doExport,
                },
            ],
        })
    }

    const pickAndRestore = async () => {
        const result = await getDocumentAsync({
            type: ['application/zip', 'application/octet-stream'],
            copyToCacheDirectory: true,
        })
        if (result.canceled) return
        const uri = result.assets[0].uri
        Alert.alert({
            title: 'Restore Backup',
            description:
                'This replaces chats and characters, plus whatever else the backup contains (settings, pictures, attachments, connections). Parts the backup does not include are left as they are. The app restarts when it finishes.',
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Restore',
                    type: 'warning',
                    onPress: () => run(() => restoreBackup(uri, setStage)),
                },
            ],
        })
    }

    return (
        <View style={{ rowGap: 8 }}>
            <SectionTitle>Full Backup</SectionTitle>
            <Text style={{ color: color.text._500 }}>
                One zip file. Chats and characters are always included.
            </Text>
            <ThemedSwitch
                label="Settings"
                description="Theme, selected prompt preset and sampler, lorebook and summary settings"
                value={options.settings}
                onChangeValue={(settings) => set({ settings })}
            />
            <ThemedSwitch
                label={`Character pictures and backgrounds${sizes ? ` (${formatSize(sizes.images)})` : ''}`}
                value={options.images}
                onChangeValue={(images) => set({ images })}
            />
            <ThemedSwitch
                label={`Chat attachments${sizes ? ` (${formatSize(sizes.attachments)})` : ''}`}
                description="Images and audio sent in messages"
                value={options.attachments}
                onChangeValue={(attachments) => set({ attachments })}
            />
            <ThemedSwitch
                label="API connections"
                description="URLs, models and settings. Keys only if enabled below."
                value={options.connections}
                onChangeValue={(connections) =>
                    set({ connections: connections, apiKeys: connections && options.apiKeys })
                }
            />
            {options.connections && (
                <ThemedSwitch
                    label="Include API keys"
                    description="Stored in plain text inside the backup."
                    value={options.apiKeys}
                    onChangeValue={(apiKeys) => set({ apiKeys })}
                />
            )}
            <ThemedButton
                label={stage ? stageLabel[stage] : 'Export Backup'}
                variant={stage ? 'disabled' : 'secondary'}
                onPress={startExport}
            />
            <ThemedButton
                label="Restore Backup"
                variant={stage ? 'disabled' : 'secondary'}
                onPress={pickAndRestore}
            />
        </View>
    )
}

export default BackupSettings
