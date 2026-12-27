import { View } from 'react-native'

import StringArrayEditor from '@components/input/StringArrayEditor'
import ThemedCheckbox from '@components/input/ThemedCheckbox'
import SectionTitle from '@components/text/SectionTitle'
import { InstructType } from '@lib/state/Instructs'
import { Theme } from '@lib/theme/ThemeManager'

const PresetRuntimeOptions = ({
    instruct,
    setInstruct,
}: {
    instruct: InstructType
    setInstruct: (instruct: InstructType) => void
}) => {
    const { color, spacing, borderRadius } = Theme.useTheme()

    return (
        <View
            style={{
                borderColor: color.neutral._400,
                borderWidth: 1,
                borderRadius: borderRadius.m,
                padding: spacing.m,
                rowGap: spacing.m,
            }}>
            <SectionTitle>Generation Stops</SectionTitle>
            <StringArrayEditor
                containerStyle={{}}
                label="Stop Sequence"
                value={instruct.stop_sequence ? instruct.stop_sequence.split(',') : []}
                setValue={(data) => {
                    setInstruct({
                        ...instruct,
                        stop_sequence: data.join(','),
                    })
                }}
                replaceNewLine="\n"
            />
            <ThemedCheckbox
                label="Use Common Stop Sequences"
                value={instruct.use_common_stop}
                onChangeValue={(b) => {
                    setInstruct({
                        ...instruct,
                        use_common_stop: b,
                    })
                }}
            />
            <ThemedCheckbox
                label="Remove Think Tags"
                value={instruct.hide_think_tags}
                onChangeValue={(b) => {
                    setInstruct({
                        ...instruct,
                        hide_think_tags: b,
                    })
                }}
            />
        </View>
    )
}

export default PresetRuntimeOptions
