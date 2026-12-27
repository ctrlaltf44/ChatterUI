import { useState } from 'react'
import { Pressable, StyleSheet, Text, View } from 'react-native'
import { useShallow } from 'zustand/react/shallow'

import ThemedSwitch from '@components/input/ThemedSwitch'
import Alert from '@components/views/Alert'
import ContextMenu from '@components/views/ContextMenu'
import { APIManagerValue, APIManager } from '@lib/engine/API/APIManagerState'
import { Theme } from '@lib/theme/ThemeManager'
import { getNestedValue } from '@lib/utils/Parsing'

import ConnectionEditor from './ConnectionEditor'

type ConnectionItemProps = {
    item: APIManagerValue
    index: number
}

const ConnectionItem: React.FC<ConnectionItemProps> = ({ item, index }) => {
    const { spacing } = Theme.useTheme()
    const styles = useStyles()
    const [showEditor, setShowEditor] = useState(false)
    const { removeValue, editValue } = APIManager.useConnectionsStore(
        useShallow((state) => ({
            removeValue: state.removeValue,
            editValue: state.editValue,
        }))
    )

    const handleDelete = () => {
        Alert.alert({
            title: 'Delete API Entry',
            description: `Are you sure you want to delete "${item.friendlyName}"?`,
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Delete API',
                    onPress: () => {
                        removeValue(index)
                    },
                    type: 'warning',
                },
            ],
        })
    }

    const template = APIManager.useConnectionsStore((state) =>
        state.getTemplates().find((entry) => entry.name === item.configName)
    )
    const modelName =
        item.model && template?.model.nameParser
            ? getNestedValue(item.model, template.model.nameParser)
            : undefined
    const subtitle = [item.configName, typeof modelName === 'string' ? modelName : undefined]
        .filter(Boolean)
        .join('  ·  ')

    return (
        <Pressable
            accessibilityRole="button"
            accessibilityLabel={`${item.friendlyName}${item.active ? ', active' : ''}`}
            onPress={() => setShowEditor(true)}
            style={[styles.container, item.active && styles.containerActive]}>
            <ConnectionEditor
                index={index}
                originalValues={item}
                show={showEditor}
                close={() => setShowEditor(false)}
            />
            <View style={{ flex: 1, rowGap: spacing.xs }}>
                <Text numberOfLines={1} style={item.active ? styles.name : styles.nameInactive}>
                    {item.friendlyName}
                </Text>
                <Text numberOfLines={1} style={styles.config}>
                    {subtitle}
                </Text>
            </View>
            <ThemedSwitch
                value={item.active}
                onChangeValue={(value) => editValue({ ...item, active: value }, index)}
            />
            <ContextMenu
                triggerIcon="ellipsis"
                placement="bottom"
                buttons={[
                    {
                        label: 'Edit',
                        icon: 'edit',
                        onPress: (close) => {
                            close()
                            setShowEditor(true)
                        },
                    },
                    {
                        label: 'Delete',
                        icon: 'delete',
                        variant: 'warning',
                        onPress: (close) => {
                            close()
                            handleDelete()
                        },
                    },
                ]}
            />
        </Pressable>
    )
}

export default ConnectionItem

const useStyles = () => {
    const { color, spacing, borderWidth, borderRadius, fontSize } = Theme.useTheme()
    return StyleSheet.create({
        container: {
            flexDirection: 'row',
            alignItems: 'center',
            columnGap: spacing.m,
            borderColor: color.neutral._300,
            borderWidth: borderWidth.s,
            borderRadius: borderRadius.l,
            paddingLeft: spacing.xl,
            paddingRight: spacing.m,
            paddingVertical: spacing.m,
            minHeight: 72,
        },

        containerActive: {
            borderColor: color.primary._500,
            borderWidth: borderWidth.m,
        },

        name: {
            fontSize: fontSize.l,
            color: color.text._100,
            fontWeight: '600',
        },

        nameInactive: {
            fontSize: fontSize.l,
            color: color.text._300,
        },

        config: {
            fontSize: fontSize.s,
            color: color.text._500,
        },
    })
}
