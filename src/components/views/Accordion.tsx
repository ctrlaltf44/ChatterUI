import { Entypo } from '@expo/vector-icons'
import React, { useState } from 'react'
import { Pressable, Text, TextStyle, View, ViewProps, ViewStyle } from 'react-native'

import { Theme } from '@lib/theme/ThemeManager'

interface AccordionProps extends ViewProps {
    defaultState?: boolean
    label?: string
    labelStyle?: TextStyle
    accordionStyle?: ViewStyle
    persistKey?: string
}

const persistedAccordionState = new Map<string, boolean>()

const Accordion: React.FC<AccordionProps> = ({
    defaultState = false,
    label = '',
    labelStyle = {},
    accordionStyle = {},
    persistKey,
    children,
    ...rest
}) => {
    const { color, spacing, borderRadius } = Theme.useTheme()

    const [show, setShow] = useState(
        persistKey ? (persistedAccordionState.get(persistKey) ?? defaultState) : defaultState
    )
    const toggleShow = () => {
        setShow((current) => {
            const next = !current
            if (persistKey) persistedAccordionState.set(persistKey, next)
            return next
        })
    }

    return (
        <View {...rest}>
            <Pressable
                accessibilityLabel={label}
                accessibilityRole="button"
                accessibilityState={{ expanded: show }}
                accessibilityHint={show ? 'Collapses this section' : 'Expands this section'}
                onPress={toggleShow}
                style={{
                    backgroundColor: color.neutral._300,
                    paddingVertical: spacing.m,
                    borderTopLeftRadius: borderRadius.m,
                    borderTopRightRadius: borderRadius.m,
                    borderBottomLeftRadius: show ? 0 : borderRadius.m,
                    borderBottomRightRadius: show ? 0 : borderRadius.m,
                    paddingHorizontal: spacing.l,
                    justifyContent: 'space-between',
                    flexDirection: 'row',
                    alignItems: 'center',
                    minHeight: 48,
                    ...accordionStyle,
                }}>
                <Text style={{ color: color.text._100, ...labelStyle }}>{label}</Text>
                <Entypo
                    name={show ? 'chevron-up' : 'chevron-down'}
                    color={color.primary._800}
                    size={18}
                />
            </Pressable>

            {show && (
                <View
                    style={{
                        backgroundColor: color.neutral._100,
                        borderColor: color.neutral._300,
                        borderWidth: 2,
                        paddingHorizontal: spacing.l,
                        paddingTop: spacing.l,
                        paddingBottom: spacing.m,
                        borderBottomLeftRadius: borderRadius.m,
                        borderBottomRightRadius: borderRadius.m,
                    }}>
                    {children}
                </View>
            )}
        </View>
    )
}

export default Accordion
