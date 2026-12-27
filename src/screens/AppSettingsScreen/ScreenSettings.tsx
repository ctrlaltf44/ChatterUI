import { useTextIntentStatus } from '@vali98/react-native-process-text'
import * as KeepAwake from 'expo-keep-awake'
import React from 'react'
import { View } from 'react-native'
import { useMMKVBoolean } from 'react-native-mmkv'

import ThemedSwitch from '@components/input/ThemedSwitch'
import SectionTitle from '@components/text/SectionTitle'
import { AppSettings } from '@lib/constants/GlobalValues'

const ScreenSettings = () => {
    const [unlockOrientation, setUnlockOrientation] = useMMKVBoolean(AppSettings.UnlockOrientation)
    const [keepAwake, setKeepAwake] = useMMKVBoolean(AppSettings.KeepAwake)
    const { enabled: textIntent, setEnabled: setTextIntent } = useTextIntentStatus()
    return (
        <View style={{ rowGap: 8 }}>
            <SectionTitle>System</SectionTitle>
            <ThemedSwitch
                label="Unlock Orientation"
                description="Allows landscape on phones (App restart required)"
                value={unlockOrientation}
                onChangeValue={setUnlockOrientation}
            />

            <ThemedSwitch
                label="Keep Awake"
                description="Keeps app awake in foreground"
                value={keepAwake}
                onChangeValue={(value) => {
                    setKeepAwake(value)
                    if (value) KeepAwake.activateKeepAwakeAsync()
                    else KeepAwake.deactivateKeepAwake()
                }}
            />
            <ThemedSwitch
                label="Ask In ChatterUI"
                value={textIntent}
                onChangeValue={setTextIntent}
                description="Adds ChatterUI as a search option when highlighting text"
            />
        </View>
    )
}

export default ScreenSettings
