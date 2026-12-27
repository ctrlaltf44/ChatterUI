import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'

import HorizontalSelector from '@components/input/HorizontalSelector'
import ThemedSlider from '@components/input/ThemedSlider'
import ThemedSwitch from '@components/input/ThemedSwitch'
import HeaderTitle from '@components/views/HeaderTitle'
import { Lorebooks } from '@lib/state/Lorebooks'
import { Theme } from '@lib/theme/ThemeManager'

const LorebookSettingsScreen = () => {
    const { spacing } = Theme.useTheme()
    const settings = Lorebooks.useSettingsStore()
    const updateSettings = settings.updateSettings

    return (
        <KeyboardAwareScrollView
            style={{
                marginVertical: spacing.xl2,
                paddingHorizontal: spacing.xl2,
                paddingBottom: spacing.xl3,
            }}
            contentContainerStyle={{ rowGap: spacing.sm }}>
            <HeaderTitle title="Lorebook Settings" />

            <ThemedSlider
                label="Scan Depth"
                value={settings.scanDepth}
                onValueChange={(value) => updateSettings({ scanDepth: value })}
                min={1}
                max={20}
                step={1}
            />

            <ThemedSlider
                label="Minimum Activations"
                value={settings.minActivations}
                onValueChange={(value) => updateSettings({ minActivations: value })}
                min={0}
                max={20}
                step={1}
            />

            <ThemedSlider
                label="Minimum Activation Depth Max"
                value={settings.minActivationsDepthMax}
                onValueChange={(value) => updateSettings({ minActivationsDepthMax: value })}
                min={0}
                max={50}
                step={1}
            />

            <ThemedSlider
                label="Context Budget Percent"
                value={settings.contextBudgetPercent}
                onValueChange={(value) => updateSettings({ contextBudgetPercent: value })}
                min={1}
                max={100}
                step={1}
            />

            <ThemedSlider
                label="Budget Cap"
                value={settings.budgetCap}
                onValueChange={(value) => updateSettings({ budgetCap: value })}
                min={0}
                max={8192}
                step={128}
            />

            <ThemedSlider
                label="Max Recursion Steps"
                value={settings.maxRecursionSteps}
                onValueChange={(value) => updateSettings({ maxRecursionSteps: value })}
                min={0}
                max={10}
                step={1}
            />

            <HorizontalSelector
                label="Key Matching"
                values={[
                    { label: 'Partial', value: 'partial' },
                    { label: 'Whole Word', value: 'whole' },
                ]}
                selected={settings.matchWholeWords ? 'whole' : 'partial'}
                onPress={(value) => updateSettings({ matchWholeWords: value === 'whole' })}
            />

            <ThemedSwitch
                label="Include Names"
                value={settings.includeNames}
                onChangeValue={(value) => updateSettings({ includeNames: value })}
            />

            <ThemedSwitch
                label="Recursive Scanning"
                value={settings.recursiveScanning}
                onChangeValue={(value) => updateSettings({ recursiveScanning: value })}
            />

            <ThemedSwitch
                label="Case Sensitive"
                value={settings.caseSensitive}
                onChangeValue={(value) => updateSettings({ caseSensitive: value })}
            />
        </KeyboardAwareScrollView>
    )
}

export default LorebookSettingsScreen
