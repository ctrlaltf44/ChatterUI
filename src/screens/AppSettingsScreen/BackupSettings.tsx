import { getDocumentAsync } from 'expo-document-picker'
import { useState } from 'react'
import { Text, View } from 'react-native'

import ThemedButton from '@components/buttons/ThemedButton'
import ThemedSwitch from '@components/input/ThemedSwitch'
import SectionTitle from '@components/text/SectionTitle'
import Alert from '@components/views/Alert'
import { BackupStage, exportBackup, restoreBackup } from '@lib/backup/actions'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'

const stageLabel: Record<BackupStage, string> = {
    preparing: 'Copying data...',
    packing: 'Compressing...',
    saving: 'Saving to Downloads...',
    extracting: 'Extracting...',
    validating: 'Checking backup...',
}

const BackupSettings = () => {
    const { color } = Theme.useTheme()
    const [includeApiKeys, setIncludeApiKeys] = useState(false)
    const [stage, setStage] = useState<BackupStage>()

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
                'This replaces all chats, characters, settings and media with the backup. The app restarts when it finishes.\n\nExport a backup first if you want to keep the current data.',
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
                One zip with the database, settings, character images and attachments.
            </Text>
            <ThemedSwitch
                label="Include API keys"
                description="Off by default. Anyone with the file can read included keys."
                value={includeApiKeys}
                onChangeValue={setIncludeApiKeys}
            />
            <ThemedButton
                label={stage ? stageLabel[stage] : 'Export Backup'}
                variant={stage ? 'disabled' : 'secondary'}
                onPress={() =>
                    run(() => exportBackup(includeApiKeys, setStage), 'Backup saved to Downloads')
                }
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
