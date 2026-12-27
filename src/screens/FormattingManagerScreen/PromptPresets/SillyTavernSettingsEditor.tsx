import { useState } from 'react'
import { Text, View } from 'react-native'

import DropdownSheet from '@components/input/DropdownSheet'
import HorizontalSelector from '@components/input/HorizontalSelector'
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
    presetNumberFields,
    sillyTavernBooleanFields,
    sillyTavernFormatFields,
    sillyTavernHelperPromptFields,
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
    field: (typeof presetNumberFields)[number]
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

const SillyTavernSettingsEditor = ({
    settings,
    updateSetting,
}: {
    settings: Record<string, unknown>
    updateSetting: (key: string, value: unknown) => void
}) => {
    const { spacing } = Theme.useTheme()
    const [section, setSection] = useState<'helpers' | 'formats' | 'options'>('helpers')

    return (
        <View style={{ rowGap: spacing.l }}>
            <HorizontalSelector
                selected={section}
                onPress={setSection}
                values={[
                    { label: 'Helpers', value: 'helpers' },
                    { label: 'Formats', value: 'formats' },
                    { label: 'Options', value: 'options' },
                ]}
            />

            {section === 'helpers' && (
                <View style={{ rowGap: spacing.l }}>
                    {sillyTavernHelperPromptFields.map((field) => (
                        <ThemedTextInput
                            key={field.key}
                            label={field.label}
                            value={getSettingString(settings, field.key)}
                            onChangeText={(text) => updateSetting(field.key, text)}
                            numberOfLines={field.lines}
                            multiline
                        />
                    ))}
                </View>
            )}

            {section === 'formats' && (
                <View style={{ rowGap: spacing.l }}>
                    {sillyTavernFormatFields.map((field) => (
                        <ThemedTextInput
                            key={field.key}
                            label={field.label}
                            value={getSettingString(settings, field.key)}
                            onChangeText={(text) => updateSetting(field.key, text)}
                            numberOfLines={field.lines}
                            multiline
                        />
                    ))}
                    <ThinkingFormatsEditor
                        formats={normalizeChatterUIThinkingFormats(settings)}
                        setFormats={(formats) =>
                            updateSetting('chatterui_thinking_formats', formats)
                        }
                    />
                </View>
            )}

            {section === 'options' && (
                <View style={{ rowGap: spacing.m }}>
                    <SectionTitle>Toggles</SectionTitle>
                    <View style={{ rowGap: spacing.xs }}>
                        {sillyTavernBooleanFields.map((field) => (
                            <ThemedSwitch
                                key={field.key}
                                label={field.label}
                                value={getSettingBoolean(settings, field.key)}
                                onChangeValue={(value) => updateSetting(field.key, value)}
                            />
                        ))}
                    </View>

                    <SectionTitle>Choices</SectionTitle>
                    <View style={{ rowGap: spacing.m }}>
                        {presetChoiceFields.map((field) => (
                            <PresetChoiceControl
                                key={field.key}
                                field={field}
                                settings={settings}
                                updateSetting={updateSetting}
                            />
                        ))}
                    </View>

                    {settings.chatterui_space_replacement === 'custom' && (
                        <ThemedTextInput
                            label="Custom Space Character"
                            description="One character, sent in place of every space and turned back into spaces on receipt"
                            value={getSettingString(settings, 'chatterui_space_replacement_custom')}
                            onChangeText={(text) =>
                                updateSetting('chatterui_space_replacement_custom', text)
                            }
                        />
                    )}

                    <SectionTitle>Numbers</SectionTitle>
                    <View style={{ rowGap: spacing.m }}>
                        {presetNumberFields.map((field) => (
                            <PresetNumberControl
                                key={field.key}
                                field={field}
                                settings={settings}
                                updateSetting={updateSetting}
                            />
                        ))}
                    </View>
                </View>
            )}
        </View>
    )
}

export default SillyTavernSettingsEditor
