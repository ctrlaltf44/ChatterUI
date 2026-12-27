import { useState } from 'react'
import { Text, View } from 'react-native'

import ThemedButton from '@components/buttons/ThemedButton'
import DropdownSheet from '@components/input/DropdownSheet'
import ThemedSwitch from '@components/input/ThemedSwitch'
import ThemedTextInput from '@components/input/ThemedTextInput'
import SectionTitle from '@components/text/SectionTitle'
import { Theme } from '@lib/theme/ThemeManager'
import { normalizeChatterUIThinkingFormats } from '@lib/utils/SillyTavernPreset'

import {
    getSettingBoolean,
    getSettingChoice,
    getSettingString,
    presetChoiceFields,
    PresetSettingRow,
    presetSettingGroups,
    unusedPresetRows,
} from './constants'
import ThinkingFormatsEditor from './ThinkingFormatsEditor'

const PresetChoiceControl = ({
    field,
    settings,
    updateSetting,
}: {
    field: (typeof presetChoiceFields)[number]
    settings: Record<string, unknown>
    updateSetting: (key: string, value: unknown) => void
}) => {
    const { color } = Theme.useTheme()
    const { selected, options } = getSettingChoice(settings, field.key, field.options)
    return (
        <View style={{ flex: 1 }}>
            <Text style={{ color: color.text._100, marginBottom: 8 }}>{field.label}</Text>
            <DropdownSheet
                selected={selected}
                data={options}
                labelExtractor={(item) => item.label}
                onChangeValue={(item) => updateSetting(field.key, item.value)}
                modalTitle={field.label}
            />
        </View>
    )
}

const PresetNumberControl = ({
    field,
    settings,
    updateSetting,
}: {
    field: { key: string; label: string }
    settings: Record<string, unknown>
    updateSetting: (key: string, value: unknown) => void
}) => (
    <ThemedTextInput
        label={field.label}
        value={getSettingString(settings, field.key)}
        keyboardType="numeric"
        onChangeText={(text) => {
            const trimmed = text.trim()
            if (!trimmed) {
                updateSetting(field.key, '')
                return
            }
            const value = Number(trimmed)
            if (Number.isFinite(value)) updateSetting(field.key, value)
        }}
    />
)

const SettingRowControl = ({
    row,
    settings,
    updateSetting,
}: {
    row: PresetSettingRow
    settings: Record<string, unknown>
    updateSetting: (key: string, value: unknown) => void
}) => {
    switch (row.kind) {
        case 'toggle':
            return (
                <ThemedSwitch
                    label={row.label}
                    description={row.description}
                    value={getSettingBoolean(settings, row.key)}
                    onChangeValue={(value) => updateSetting(row.key, value)}
                />
            )
        case 'choice':
            return (
                <PresetChoiceControl
                    field={row.field}
                    settings={settings}
                    updateSetting={updateSetting}
                />
            )
        case 'number':
            return (
                <PresetNumberControl
                    field={row}
                    settings={settings}
                    updateSetting={updateSetting}
                />
            )
        case 'text':
            return (
                <ThemedTextInput
                    label={row.label}
                    description={row.description}
                    value={getSettingString(settings, row.key)}
                    onChangeText={(text) => updateSetting(row.key, text)}
                    numberOfLines={row.lines}
                    multiline
                />
            )
    }
}

const SillyTavernSettingsEditor = ({
    settings,
    updateSetting,
}: {
    settings: Record<string, unknown>
    updateSetting: (key: string, value: unknown) => void
}) => {
    const { spacing, color } = Theme.useTheme()
    const [showUnused, setShowUnused] = useState(false)

    return (
        <View style={{ rowGap: spacing.xl }}>
            {presetSettingGroups.map((group) => (
                <View key={group.title} style={{ rowGap: spacing.m }}>
                    <SectionTitle>{group.title}</SectionTitle>
                    {group.rows.map((row) => (
                        <SettingRowControl
                            key={row.kind === 'choice' ? row.field.key : row.key}
                            row={row}
                            settings={settings}
                            updateSetting={updateSetting}
                        />
                    ))}
                    {group.title === 'Message Handling' &&
                        settings.chatterui_space_replacement === 'custom' && (
                            <ThemedTextInput
                                label="Custom Space Character"
                                description="One character, sent in place of every space and turned back into spaces on receipt"
                                value={getSettingString(
                                    settings,
                                    'chatterui_space_replacement_custom'
                                )}
                                onChangeText={(text) =>
                                    updateSetting('chatterui_space_replacement_custom', text)
                                }
                            />
                        )}
                    {group.title === 'Formats' && (
                        <ThinkingFormatsEditor
                            formats={normalizeChatterUIThinkingFormats(settings)}
                            setFormats={(formats) =>
                                updateSetting('chatterui_thinking_formats', formats)
                            }
                        />
                    )}
                </View>
            ))}

            <View style={{ rowGap: spacing.m }}>
                <ThemedButton
                    label={
                        showUnused ? 'Hide unused SillyTavern fields' : 'Unused SillyTavern fields'
                    }
                    iconName={showUnused ? 'up' : 'down'}
                    variant="tertiary"
                    onPress={() => setShowUnused(!showUnused)}
                />
                {showUnused && (
                    <>
                        <Text style={{ color: color.text._400 }}>
                            Not used by ChatterUI. Kept so the preset exports back to SillyTavern
                            unchanged.
                        </Text>
                        {unusedPresetRows.map((row) => (
                            <SettingRowControl
                                key={row.kind === 'choice' ? row.field.key : row.key}
                                row={row}
                                settings={settings}
                                updateSetting={updateSetting}
                            />
                        ))}
                    </>
                )}
            </View>
        </View>
    )
}

export default SillyTavernSettingsEditor
