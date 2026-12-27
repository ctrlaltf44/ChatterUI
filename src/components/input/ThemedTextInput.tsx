import { Text, TextInput, TextInputProps, View, ViewStyle } from 'react-native'

import { useUnfocusTextInput } from '@lib/hooks/UnfocusTextInput'
import { Theme } from '@lib/theme/ThemeManager'

interface ThemedTextInputProps extends TextInputProps {
    label?: string
    description?: string
    value: string
    containerStyle?: ViewStyle
    autoUnfocus?: boolean
}

const ThemedTextInput: React.FC<ThemedTextInputProps> = ({
    label,
    description,
    numberOfLines,
    multiline = false,
    style = undefined,
    autoUnfocus = true,
    containerStyle = {},
    ...rest
}) => {
    const { color } = Theme.useTheme()
    const ref = useUnfocusTextInput()
    const accessibilityLabel = rest.accessibilityLabel ?? label
    const accessibilityHint = rest.accessibilityHint ?? description

    const isMultiline = (!!numberOfLines && numberOfLines > 1) || multiline
    // Android cannot scroll a non-editable multiline TextInput. Emulate
    // read-only instead: keep the input natively editable so it scrolls, but
    // drop all text events and never open the keyboard. Selection and copy
    // still work; the controlled value snaps back any injected change.
    const emulateReadOnly = isMultiline && rest.editable === false
    const readOnlyOverrides = emulateReadOnly
        ? {
              editable: true,
              onChangeText: undefined,
              showSoftInputOnFocus: false,
              autoCorrect: false,
          }
        : {}

    return (
        <View
            style={{
                flex: 1,
                ...containerStyle,
            }}>
            {label && (
                <Text
                    style={{
                        color: color.text._100,
                        marginBottom: 8,
                    }}>
                    {label}
                </Text>
            )}
            <TextInput
                {...rest}
                {...readOnlyOverrides}
                ref={autoUnfocus ? ref : null}
                accessibilityLabel={accessibilityLabel}
                accessibilityHint={accessibilityHint}
                multiline={isMultiline}
                numberOfLines={numberOfLines}
                style={[
                    {
                        color: color.text._100,
                        borderColor: color.neutral._400,
                        borderWidth: 1,
                        paddingVertical: 8,
                        paddingHorizontal: 12,
                        borderRadius: 8,
                        textAlignVertical: numberOfLines && numberOfLines > 1 ? `top` : `center`,
                    },
                    style,
                ]}
                placeholder={rest.placeholder ?? '----'}
                placeholderTextColor={rest.placeholderTextColor ?? color.text._500}
            />
            {description && (
                <Text
                    style={{
                        color: color.text._400,
                        marginTop: 6,
                    }}>
                    {description}
                </Text>
            )}
        </View>
    )
}

export default ThemedTextInput
