import { AntDesign } from '@expo/vector-icons'
import { PanResponder, Pressable, Switch, Text, View } from 'react-native'

import ContextMenu from '@components/views/ContextMenu'
import { Theme } from '@lib/theme/ThemeManager'
import { SILLYTAVERN_BUILT_IN_IDENTIFIERS, SillyTavernPrompt } from '@lib/utils/SillyTavernPreset'

import { getPromptPreview, markerSourceLabels, PROMPT_ROW_HEIGHT } from './constants'

const PromptOrderRow = ({
    entry,
    prompt,
    index,
    onEdit,
    onToggle,
    onDuplicate,
    onDelete,
    dragResponder,
}: {
    entry: { identifier: string; enabled: boolean }
    prompt: SillyTavernPrompt
    index: number
    onEdit: () => void
    onToggle: (enabled: boolean) => void
    onDuplicate: () => void
    onDelete: () => void
    dragResponder: ReturnType<typeof PanResponder.create>
}) => {
    const { color, spacing, borderRadius, fontSize } = Theme.useTheme()
    const preview = getPromptPreview(prompt)
    const metadata = [
        `#${index + 1}`,
        prompt.role ?? 'system',
        prompt.marker ? 'marker' : undefined,
        prompt.system_prompt ? 'system prompt' : undefined,
        prompt.injection_position === 1 ? 'in-chat' : 'relative',
        prompt.enabled === false ? 'definition flag off' : undefined,
    ]
        .filter(Boolean)
        .join(' | ')

    return (
        <Pressable
            onPress={onEdit}
            style={{
                borderColor: entry.enabled ? color.neutral._400 : color.neutral._300,
                borderWidth: 1,
                borderRadius: borderRadius.m,
                paddingVertical: spacing.m,
                paddingRight: spacing.s,
                flexDirection: 'row',
                alignItems: 'center',
                columnGap: spacing.s,
                height: PROMPT_ROW_HEIGHT,
                opacity: entry.enabled ? 1 : 0.6,
            }}>
            <View
                {...dragResponder.panHandlers}
                accessibilityLabel={`Drag to reorder ${prompt.name}`}
                style={{
                    alignSelf: 'stretch',
                    justifyContent: 'center',
                    paddingHorizontal: spacing.m,
                }}>
                <AntDesign name="menu" size={20} color={color.text._500} />
            </View>
            <View style={{ flex: 1, rowGap: spacing.xs }}>
                <Text numberOfLines={1} style={{ color: color.text._100, fontWeight: '600' }}>
                    {prompt.name}
                </Text>
                <Text numberOfLines={1} style={{ color: color.text._400, fontSize: fontSize.s }}>
                    {metadata}
                </Text>
                {!!preview && (
                    <Text
                        numberOfLines={1}
                        style={{
                            fontSize: fontSize.s,
                            color: markerSourceLabels[prompt.identifier]
                                ? color.primary._700
                                : color.text._500,
                        }}>
                        {preview}
                    </Text>
                )}
            </View>
            <Switch
                trackColor={{
                    false: color.neutral._300,
                    true: color.neutral._500,
                }}
                thumbColor={entry.enabled ? color.primary._500 : color.neutral._400}
                onValueChange={onToggle}
                value={entry.enabled}
            />
            <ContextMenu
                triggerIcon="ellipsis"
                placement="bottom"
                buttons={[
                    {
                        label: 'Edit',
                        icon: 'edit',
                        onPress: (close) => {
                            onEdit()
                            close()
                        },
                    },
                    {
                        label: 'Duplicate',
                        icon: 'copy',
                        onPress: (close) => {
                            onDuplicate()
                            close()
                        },
                    },
                    {
                        label: SILLYTAVERN_BUILT_IN_IDENTIFIERS.has(prompt.identifier)
                            ? 'Detach from Profile'
                            : 'Delete',
                        icon: SILLYTAVERN_BUILT_IN_IDENTIFIERS.has(prompt.identifier)
                            ? 'disconnect'
                            : 'delete',
                        variant: SILLYTAVERN_BUILT_IN_IDENTIFIERS.has(prompt.identifier)
                            ? 'normal'
                            : 'warning',
                        onPress: (close) => {
                            onDelete()
                            close()
                        },
                    },
                ]}
            />
        </Pressable>
    )
}

export default PromptOrderRow
