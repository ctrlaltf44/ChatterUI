import React from 'react'
import { Pressable, Switch, Text, View } from 'react-native'

import { Theme } from '@lib/theme/ThemeManager'

interface ThemedSwitchProps {
    description?: string
    label?: string
    value: boolean | undefined
    onChangeValue: (b: boolean) => void
}

const ThemedSwitch: React.FC<ThemedSwitchProps> = ({
    description,
    label,
    value,
    onChangeValue,
}) => {
    const { color, spacing, fontSize } = Theme.useTheme()
    return (
        <Pressable
            accessibilityRole="switch"
            accessibilityLabel={label}
            accessibilityHint={description}
            accessibilityState={{ checked: !!value }}
            onPress={() => onChangeValue(!value)}
            style={{
                flexDirection: 'row',
                alignItems: 'center',
                columnGap: spacing.l,
                paddingVertical: spacing.m,
                minHeight: 48,
            }}>
            {(label || description) && (
                <View style={{ flex: 1, rowGap: spacing.xs }}>
                    {label && (
                        <Text style={{ color: value ? color.text._100 : color.text._300 }}>
                            {label}
                        </Text>
                    )}
                    {description && (
                        <Text style={{ color: color.text._400, fontSize: fontSize.s }}>
                            {description}
                        </Text>
                    )}
                </View>
            )}
            <Switch
                importantForAccessibility="no"
                trackColor={{
                    false: color.neutral._300,
                    true: color.neutral._500,
                }}
                thumbColor={value ? color.primary._500 : color.neutral._400}
                ios_backgroundColor="#3e3e3e"
                onValueChange={onChangeValue}
                value={!!value}
            />
        </Pressable>
    )
}

export default ThemedSwitch
