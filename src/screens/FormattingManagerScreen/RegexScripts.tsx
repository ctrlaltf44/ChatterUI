import { useState } from 'react'
import { Text, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useShallow } from 'zustand/react/shallow'

import ThemedButton from '@components/buttons/ThemedButton'
import RegexScriptsEditor from '@components/formatting/RegexScriptsEditor'
import HorizontalSelector from '@components/input/HorizontalSelector'
import ThemedSwitch from '@components/input/ThemedSwitch'
import ThemedTextInput from '@components/input/ThemedTextInput'
import SectionTitle from '@components/text/SectionTitle'
import HeaderTitle from '@components/views/HeaderTitle'
import { applyRegexScripts, RegexPlacement, useTextFilterStore } from '@lib/hooks/TextFilter'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'
import { FileUtils, saveStringToDownload } from '@lib/utils/File'
import { parseRegexScriptImport } from '@lib/utils/RegexScriptImport'

const testPlacements: { label: string; value: RegexPlacement }[] = [
    { label: 'Display', value: 'display' },
    { label: 'Prompt', value: 'prompt' },
    { label: 'User', value: 'user_input' },
    { label: 'AI Output', value: 'assistant_output' },
]

const RegexScriptsScreen = () => {
    const { color, spacing } = Theme.useTheme()
    const [testInput, setTestInput] = useState('')
    const [testPlacement, setTestPlacement] = useState<RegexPlacement>('display')
    const { regexScripts, setRegexScripts, sendFilteredText, setSendFilteredText } =
        useTextFilterStore(
            useShallow((state) => ({
                sendFilteredText: state.sendFilteredText,
                setSendFilteredText: state.setSendFilteredText,
                regexScripts: state.scripts,
                setRegexScripts: state.setScripts,
            }))
        )

    const handleImport = async () => {
        const file = await FileUtils.pickText({ type: 'application/json' })
        if (!file.success) return

        try {
            const imported = parseRegexScriptImport(JSON.parse(file.data))
            const state = useTextFilterStore.getState()
            state.setScripts([...state.scripts, ...imported.scripts])

            const count = imported.scripts.length
            const unsupported = imported.unsupportedSillyTavernPlacements
            if (unsupported.length > 0) {
                Logger.warnToast(
                    `Imported ${count} regex script${count === 1 ? '' : 's'}. Unsupported SillyTavern placements were omitted: ${unsupported.join(', ')}`
                )
            } else {
                Logger.infoToast(`Imported ${count} regex script${count === 1 ? '' : 's'}`)
            }
        } catch (error) {
            Logger.errorToast(
                `Failed to import regex JSON: ${error instanceof Error ? error.message : error}`
            )
        }
    }

    const handleExport = async () => {
        try {
            const filename = await saveStringToDownload(
                JSON.stringify(regexScripts, null, 2),
                'chatterui-regex-scripts.json',
                'utf8'
            )
            Logger.infoToast(`Saved "${filename}" to Downloads`)
        } catch (error) {
            Logger.errorToast(`Failed to export regex scripts: ${error}`)
        }
    }

    const testResult = testInput
        ? applyRegexScripts(testInput, testPlacement, regexScripts).result
        : ''

    return (
        <SafeAreaView edges={['bottom']} style={{ flex: 1 }}>
            <HeaderTitle title="Regex Scripts" />
            <KeyboardAwareScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{
                    paddingHorizontal: spacing.xl,
                    paddingVertical: spacing.xl,
                    rowGap: spacing.xl,
                }}>
                <RegexScriptsEditor
                    scripts={regexScripts}
                    setScripts={setRegexScripts}
                    onImport={handleImport}
                />
                <ThemedButton
                    label="Export Regex JSON"
                    iconName="export"
                    variant="secondary"
                    onPress={handleExport}
                />
                <SectionTitle>Test Scripts</SectionTitle>
                <View style={{ rowGap: spacing.m }}>
                    <HorizontalSelector
                        selected={testPlacement}
                        onPress={setTestPlacement}
                        values={testPlacements}
                    />
                    <ThemedTextInput
                        label="Sample Text"
                        value={testInput}
                        onChangeText={setTestInput}
                        numberOfLines={4}
                        multiline
                    />
                    <Text style={{ color: color.text._300 }}>Result</Text>
                    <Text selectable style={{ color: color.text._100 }}>
                        {testResult || ' '}
                    </Text>
                    <Text style={{ color: color.text._400 }}>
                        Scripts limited by depth are skipped here because the sample has no message
                        depth.
                    </Text>
                </View>
                <ThemedSwitch
                    label="Apply Prompt Regex"
                    description="Runs scripts with the Prompt placement before text is sent for inference"
                    value={!sendFilteredText}
                    onChangeValue={(value) => setSendFilteredText(!value)}
                />
            </KeyboardAwareScrollView>
        </SafeAreaView>
    )
}

export default RegexScriptsScreen
