import { requireOptionalNativeModule } from 'expo-modules-core'

const native = requireOptionalNativeModule<{ restart: () => void }>('AppRestart')

/** Ends the process and relaunches the app. Returns false when unavailable (dev, tests). */
export const restartApp = () => {
    if (!native) return false
    native.restart()
    return true
}
