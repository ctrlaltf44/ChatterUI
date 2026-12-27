import Alert from '@components/views/Alert'

import { restartApp } from '../../modules/app-restart/src'

/**
 * Reloading JS in place after swapping the database crashed inside Nitro/MMKV, so a
 * restore cold-restarts the process instead. If that is unavailable, ask to reopen.
 */
export const finishRestore = (failure?: string) => {
    if (failure) {
        Alert.alert({
            title: 'Restore failed',
            description: `${failure}\n\nYour previous data was put back. The app will restart.`,
            buttons: [{ label: 'Restart', onPress: () => void (restartApp() || undefined) }],
        })
        return
    }
    if (restartApp()) return
    Alert.alert({
        title: 'Restore complete',
        description: 'Close and reopen the app to load the restored data.',
        buttons: [{ label: 'OK' }],
    })
}
