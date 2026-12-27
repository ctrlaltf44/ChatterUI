import { randomUUID } from 'expo-crypto'
import { Text, View } from 'react-native'

import ThemedButton from '@components/buttons/ThemedButton'
import ThemedSwitch from '@components/input/ThemedSwitch'
import ThemedTextInput from '@components/input/ThemedTextInput'
import ContextMenu from '@components/views/ContextMenu'
import { Theme } from '@lib/theme/ThemeManager'
import { ChatterUIThinkingFormat } from '@lib/utils/SillyTavernPreset'

const ThinkingFormatsEditor = ({
    formats,
    setFormats,
}: {
    formats: ChatterUIThinkingFormat[]
    setFormats: (formats: ChatterUIThinkingFormat[]) => void
}) => {
    const { color, spacing, borderRadius } = Theme.useTheme()

    const updateFormat = (id: string, patch: Partial<ChatterUIThinkingFormat>) => {
        setFormats(formats.map((format) => (format.id === id ? { ...format, ...patch } : format)))
    }

    const addFormat = () => {
        setFormats([
            ...formats,
            {
                id: randomUUID(),
                name: `Thinking Format ${formats.length + 1}`,
                enabled: true,
                role: 'system',
                content: '<think>\n{{input}}\n</think>',
                open_tag: '<think>',
                close_tag: '</think>',
                injection_position: 0,
                injection_depth: 4,
                injection_order: 100,
            },
        ])
    }

    const duplicateFormat = (format: ChatterUIThinkingFormat) => {
        setFormats([
            ...formats,
            {
                ...format,
                id: randomUUID(),
                name: `${format.name} Copy`,
            },
        ])
    }

    const deleteFormat = (id: string) => {
        setFormats(formats.filter((format) => format.id !== id))
    }

    return (
        <View style={{ rowGap: spacing.m }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: spacing.m }}>
                <Text style={{ flex: 1, color: color.text._100, fontWeight: '600' }}>
                    Thinking Formats
                </Text>
                <ThemedButton label="Add" iconName="plus" variant="secondary" onPress={addFormat} />
            </View>

            {formats.length === 0 && (
                <Text style={{ color: color.text._400 }}>
                    No thinking formats. Add one to make the UI recognize another thinking tag.
                </Text>
            )}

            {formats.map((format) => (
                <View
                    key={format.id}
                    style={{
                        borderColor: color.neutral._400,
                        borderWidth: 1,
                        borderRadius: borderRadius.m,
                        padding: spacing.m,
                        rowGap: spacing.m,
                    }}>
                    <View
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            columnGap: spacing.m,
                        }}>
                        <Text style={{ flex: 1, color: color.text._100, fontWeight: '600' }}>
                            {format.name}
                        </Text>
                        <ContextMenu
                            triggerIcon="ellipsis"
                            placement="bottom"
                            buttons={[
                                {
                                    label: 'Duplicate',
                                    icon: 'copy',
                                    onPress: (close) => {
                                        duplicateFormat(format)
                                        close()
                                    },
                                },
                                {
                                    label: 'Delete',
                                    icon: 'delete',
                                    variant: 'warning',
                                    onPress: (close) => {
                                        deleteFormat(format.id)
                                        close()
                                    },
                                },
                            ]}
                        />
                    </View>

                    <ThemedSwitch
                        label="Enabled"
                        value={format.enabled}
                        onChangeValue={(enabled) => updateFormat(format.id, { enabled })}
                    />

                    <ThemedTextInput
                        label="Name"
                        value={format.name}
                        onChangeText={(name) => updateFormat(format.id, { name })}
                    />

                    <ThemedTextInput
                        label="Opening Tag"
                        value={format.open_tag}
                        multiline
                        numberOfLines={3}
                        submitBehavior="newline"
                        onChangeText={(open_tag) =>
                            updateFormat(format.id, {
                                open_tag: open_tag,
                                content: `${open_tag}\n{{input}}\n${format.close_tag}`,
                            })
                        }
                    />

                    <ThemedTextInput
                        label="Closing Tag"
                        value={format.close_tag}
                        multiline
                        numberOfLines={3}
                        submitBehavior="newline"
                        onChangeText={(close_tag) =>
                            updateFormat(format.id, {
                                close_tag: close_tag,
                                content: `${format.open_tag}\n{{input}}\n${close_tag}`,
                            })
                        }
                    />
                </View>
            ))}
        </View>
    )
}

export default ThinkingFormatsEditor
