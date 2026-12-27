import { getEnrolledLevelAsync, SecurityLevel } from 'expo-local-authentication'
import React from 'react'
import { View } from 'react-native'
import { useMMKVBoolean } from 'react-native-mmkv'

import ThemedSwitch from '@components/input/ThemedSwitch'
import SectionTitle from '@components/text/SectionTitle'
import { AppSettings } from '@lib/constants/GlobalValues'
import { Logger } from '@lib/state/Logger'

const SecuritySettings = () => {
    const [authLocal, setAuthLocal] = useMMKVBoolean(AppSettings.LocallyAuthenticateUser)
    return (
        <View style={{ rowGap: 8 }}>
            <SectionTitle>Security</SectionTitle>
            <ThemedSwitch
                label="Lock App"
                value={authLocal}
                onChangeValue={async (value) => {
                    if (!value) {
                        setAuthLocal(false)
                        return
                    }
                    try {
                        const level = await getEnrolledLevelAsync()
                        if (level === SecurityLevel.NONE) {
                            Logger.errorToast('Configure a device lock before enabling app lock')
                            return
                        }
                        setAuthLocal(true)
                    } catch {
                        Logger.errorToast('Could not verify device authentication')
                    }
                }}
                description="Requires device authentication on launch and whenever the app leaves the foreground. Configure a device lock before enabling this option."
            />
        </View>
    )
}

export default SecuritySettings
