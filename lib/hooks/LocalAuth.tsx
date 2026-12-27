import { authenticateAsync, getEnrolledLevelAsync, SecurityLevel } from 'expo-local-authentication'
import { useCallback, useEffect, useState } from 'react'
import { AppState } from 'react-native'
import { useMMKVBoolean } from 'react-native-mmkv'

import { AppSettings } from '@lib/constants/GlobalValues'

const useLocalAuth = () => {
    const [success, setSuccess] = useState(false)
    const [retryCount, setRetryCount] = useState(0)
    const [hasAuth, sethasAuth] = useState<boolean | undefined>()
    const [enabled] = useMMKVBoolean(AppSettings.LocallyAuthenticateUser)
    // Never fail open when a lock was explicitly enabled. If device enrollment is
    // later removed, the user must restore it (or clear app data) to access secrets.
    // MMKV returns undefined before the default setting is first written; absence
    // means the opt-in lock is disabled, while an explicit true always fails shut.
    const authorized = enabled !== true || (hasAuth === true && success)
    const ready = enabled !== true || hasAuth !== undefined

    const retry = useCallback(() => {
        setRetryCount((item) => item + 1)
    }, [])

    useEffect(() => {
        if (!enabled || success || hasAuth !== true) return
        let cancelled = false
        authenticateAsync({
            promptMessage: 'Authentication Required',
            cancelLabel: 'Cancel',
        })
            .then((result) => {
                if (!cancelled) setSuccess(result.success)
            })
            .catch(() => {
                if (!cancelled) setSuccess(false)
            })
        return () => {
            cancelled = true
        }
    }, [retryCount, enabled, success, hasAuth])

    useEffect(() => {
        getEnrolledLevelAsync()
            .then((result) => sethasAuth(result !== SecurityLevel.NONE))
            .catch(() => sethasAuth(false))
    }, [])

    useEffect(() => {
        if (!enabled) {
            setSuccess(false)
            return
        }
        // Lock as soon as the app loses focus so the app-switcher snapshot and
        // every subsequent foreground require authentication again.
        const subscription = AppState.addEventListener('change', (state) => {
            if (state !== 'active') setSuccess(false)
        })
        return () => subscription.remove()
    }, [enabled])

    return { authorized, ready, retry }
}

export default useLocalAuth
