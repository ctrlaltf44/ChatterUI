import { Text, View } from 'react-native'

import ThemedButton from '@components/buttons/ThemedButton'
import StringArrayEditor from '@components/input/StringArrayEditor'
import ThemedCheckbox from '@components/input/ThemedCheckbox'
import ThemedTextInput from '@components/input/ThemedTextInput'
import SectionTitle from '@components/text/SectionTitle'
import { createBlankRegexScript, RegexPlacement, RegexScript } from '@lib/hooks/TextFilter'
import { Theme } from '@lib/theme/ThemeManager'

const regexPlacements: { key: RegexPlacement; label: string }[] = [
    { key: 'display', label: 'Display' },
    { key: 'prompt', label: 'Prompt' },
    { key: 'user_input', label: 'User Input' },
    { key: 'assistant_output', label: 'Assistant Output' },
]

const RegexScriptsEditor = ({
    scripts,
    setScripts,
    onImport,
}: {
    scripts: RegexScript[]
    setScripts: (scripts: RegexScript[]) => void
    onImport: () => void
}) => {
    const { color, spacing, borderRadius } = Theme.useTheme()

    const updateScript = (index: number, update: Partial<RegexScript>) => {
        setScripts(scripts.map((script, i) => (i === index ? { ...script, ...update } : script)))
    }

    const moveScript = (index: number, direction: -1 | 1) => {
        const target = index + direction
        if (target < 0 || target >= scripts.length) return
        const next = [...scripts]
        const [script] = next.splice(index, 1)
        next.splice(target, 0, script)
        setScripts(next)
    }

    const deleteScript = (index: number) => {
        setScripts(scripts.filter((_, i) => i !== index))
    }

    const togglePlacement = (script: RegexScript, placement: RegexPlacement) => {
        return script.placements.includes(placement)
            ? script.placements.filter((item) => item !== placement)
            : [...script.placements, placement]
    }

    return (
        <View style={{ rowGap: spacing.m }}>
            <SectionTitle>Regex Scripts</SectionTitle>
            <Text style={{ color: color.text._400 }}>
                Ordered find/replace scripts. Use JavaScript regex flags, capture groups like $1,
                and macros like {'{{match}}'}, {'{{prefix}}'}, {'{{suffix}}'}, or {'{{group::1}}'}.
                ChatterUI and SillyTavern regex JSON files are supported.
            </Text>
            <ThemedButton
                label="Import Regex JSON"
                iconName="import"
                variant="secondary"
                onPress={onImport}
            />

            {scripts.map((script, index) => (
                <View
                    key={script.id}
                    style={{
                        borderWidth: 1,
                        borderColor: color.neutral._400,
                        borderRadius: borderRadius.m,
                        padding: spacing.m,
                        rowGap: spacing.m,
                    }}>
                    <View style={{ flexDirection: 'row', columnGap: spacing.s }}>
                        <ThemedButton
                            iconName="up"
                            variant={index === 0 ? 'disabled' : 'secondary'}
                            onPress={() => moveScript(index, -1)}
                        />
                        <ThemedButton
                            iconName="down"
                            variant={index === scripts.length - 1 ? 'disabled' : 'secondary'}
                            onPress={() => moveScript(index, 1)}
                        />
                        <ThemedButton
                            iconName="delete"
                            variant="critical"
                            onPress={() => deleteScript(index)}
                        />
                    </View>
                    <ThemedCheckbox
                        label={script.enabled ? 'Enabled' : 'Disabled'}
                        value={script.enabled}
                        onChangeValue={(enabled) => updateScript(index, { enabled })}
                    />
                    <ThemedTextInput
                        label="Name"
                        value={script.name}
                        onChangeText={(name) => updateScript(index, { name })}
                    />
                    <ThemedTextInput
                        label="Find Regex"
                        value={script.find}
                        onChangeText={(find) => updateScript(index, { find })}
                        multiline
                        numberOfLines={3}
                    />
                    <ThemedTextInput
                        label="Replace With"
                        value={script.replace}
                        onChangeText={(replace) => updateScript(index, { replace })}
                        multiline
                        numberOfLines={3}
                    />
                    <ThemedTextInput
                        label="Flags"
                        value={script.flags}
                        onChangeText={(flags) => updateScript(index, { flags })}
                    />
                    <View>
                        <Text style={{ color: color.text._100, marginBottom: spacing.s }}>
                            Placements
                        </Text>
                        {regexPlacements.map((placement) => (
                            <ThemedCheckbox
                                key={placement.key}
                                label={placement.label}
                                value={script.placements.includes(placement.key)}
                                onChangeValue={() =>
                                    updateScript(index, {
                                        placements: togglePlacement(script, placement.key),
                                    })
                                }
                            />
                        ))}
                    </View>
                    <ThemedCheckbox
                        label="Enable Replacement Macros"
                        value={script.substituteMacros}
                        onChangeValue={(substituteMacros) =>
                            updateScript(index, { substituteMacros })
                        }
                    />
                    <StringArrayEditor
                        label="Trim Strings"
                        value={script.trimStrings}
                        setValue={(trimStrings) => updateScript(index, { trimStrings })}
                        allowDuplicates
                        allowBlank="true"
                    />
                </View>
            ))}

            <ThemedButton
                label="Add Regex Script"
                iconName="plus"
                onPress={() => setScripts([...scripts, createBlankRegexScript()])}
            />
        </View>
    )
}

export default RegexScriptsEditor
