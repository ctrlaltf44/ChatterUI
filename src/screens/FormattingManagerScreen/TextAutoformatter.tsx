import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import Markdown from 'react-native-markdown-display'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useShallow } from 'zustand/react/shallow'

import { autoformatterData } from '@components/formatting/autoformatterData'
import ThemedCheckbox from '@components/input/ThemedCheckbox'
import SectionTitle from '@components/text/SectionTitle'
import HeaderTitle from '@components/views/HeaderTitle'
import useAutosave from '@lib/hooks/AutoSave'
import { MarkdownStyle } from '@lib/markdown/Markdown'
import { Instructs } from '@lib/state/Instructs'
import { Theme } from '@lib/theme/ThemeManager'

const TextAutoformatterScreen = () => {
    const markdownStyle = MarkdownStyle.useMarkdownStyle()
    const { color, spacing, borderRadius } = Theme.useTheme()
    const { currentInstruct, setCurrentInstruct } = Instructs.useInstruct(
        useShallow((state) => ({
            currentInstruct: state.data,
            setCurrentInstruct: state.setData,
        }))
    )

    useAutosave({
        data: currentInstruct,
        onSave: () => {
            if (currentInstruct?.id)
                Instructs.db.mutate.updateInstruct(currentInstruct.id, currentInstruct)
        },
        interval: 1000,
    })

    if (!currentInstruct) return null
    const selectedFormat = autoformatterData[currentInstruct.format_type] ?? autoformatterData[0]

    return (
        <SafeAreaView edges={['bottom']} style={{ flex: 1 }}>
            <HeaderTitle title="Text Autoformatter" />
            <KeyboardAwareScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{
                    paddingHorizontal: spacing.xl,
                    paddingVertical: spacing.xl,
                    rowGap: spacing.xl,
                }}>
                <SectionTitle>Preview</SectionTitle>
                <Markdown
                    markdownit={MarkdownStyle.Rules}
                    rules={MarkdownStyle.RenderRules}
                    style={markdownStyle}>
                    {selectedFormat.example}
                </Markdown>

                {autoformatterData.map((item, index) => (
                    <ThemedCheckbox
                        key={item.label}
                        label={item.label}
                        value={currentInstruct.format_type === index}
                        onChangeValue={(selected) => {
                            if (selected) {
                                setCurrentInstruct({
                                    ...currentInstruct,
                                    format_type: index,
                                })
                            }
                        }}
                        style={{
                            borderRadius: borderRadius.s,
                            borderColor:
                                currentInstruct.format_type === index
                                    ? color.primary._500
                                    : color.neutral._500,
                        }}
                    />
                ))}
            </KeyboardAwareScrollView>
        </SafeAreaView>
    )
}

export default TextAutoformatterScreen
