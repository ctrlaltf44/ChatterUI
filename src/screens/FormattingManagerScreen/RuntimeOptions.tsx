import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useShallow } from 'zustand/react/shallow'

import PresetRuntimeOptions from '@components/formatting/PresetRuntimeOptions'
import ThemedCheckbox from '@components/input/ThemedCheckbox'
import SectionTitle from '@components/text/SectionTitle'
import HeaderTitle from '@components/views/HeaderTitle'
import useAutosave from '@lib/hooks/AutoSave'
import { Instructs } from '@lib/state/Instructs'
import { Theme } from '@lib/theme/ThemeManager'

const RuntimeOptionsScreen = () => {
    const { spacing } = Theme.useTheme()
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

    return (
        <SafeAreaView edges={['bottom']} style={{ flex: 1 }}>
            <HeaderTitle title="Runtime Options" />
            <KeyboardAwareScrollView
                showsVerticalScrollIndicator={false}
                contentContainerStyle={{
                    paddingHorizontal: spacing.xl,
                    paddingVertical: spacing.xl,
                    rowGap: spacing.xl,
                }}>
                <PresetRuntimeOptions instruct={currentInstruct} setInstruct={setCurrentInstruct} />

                <SectionTitle>Context & Character Card</SectionTitle>
                <ThemedCheckbox
                    label="Wrap In Newline"
                    value={currentInstruct.wrap}
                    onChangeValue={(wrap) => setCurrentInstruct({ ...currentInstruct, wrap })}
                />
                <ThemedCheckbox
                    label="Include Names"
                    value={currentInstruct.names}
                    onChangeValue={(names) => setCurrentInstruct({ ...currentInstruct, names })}
                />
                <ThemedCheckbox
                    label="Add Timestamp"
                    value={currentInstruct.timestamp}
                    onChangeValue={(timestamp) =>
                        setCurrentInstruct({ ...currentInstruct, timestamp })
                    }
                />
                <ThemedCheckbox
                    label="Use Examples"
                    value={currentInstruct.examples}
                    onChangeValue={(examples) =>
                        setCurrentInstruct({ ...currentInstruct, examples })
                    }
                />
                <ThemedCheckbox
                    label="Use Scenario"
                    value={currentInstruct.scenario}
                    onChangeValue={(scenario) =>
                        setCurrentInstruct({ ...currentInstruct, scenario })
                    }
                />
                <ThemedCheckbox
                    label="Use Personality"
                    value={currentInstruct.personality}
                    onChangeValue={(personality) =>
                        setCurrentInstruct({ ...currentInstruct, personality })
                    }
                />

                <SectionTitle>Attachments</SectionTitle>
                <ThemedCheckbox
                    label="Send Images"
                    value={currentInstruct.send_images}
                    onChangeValue={(send_images) =>
                        setCurrentInstruct({ ...currentInstruct, send_images })
                    }
                />
                <ThemedCheckbox
                    label="Send Documents"
                    value={currentInstruct.send_documents}
                    onChangeValue={(send_documents) =>
                        setCurrentInstruct({ ...currentInstruct, send_documents })
                    }
                />
                <ThemedCheckbox
                    label="Send Audio"
                    value={currentInstruct.send_audio}
                    onChangeValue={(send_audio) =>
                        setCurrentInstruct({ ...currentInstruct, send_audio })
                    }
                />
                <ThemedCheckbox
                    label="Use Last Image Only"
                    value={currentInstruct.last_image_only}
                    onChangeValue={(last_image_only) =>
                        setCurrentInstruct({ ...currentInstruct, last_image_only })
                    }
                />
            </KeyboardAwareScrollView>
        </SafeAreaView>
    )
}

export default RuntimeOptionsScreen
