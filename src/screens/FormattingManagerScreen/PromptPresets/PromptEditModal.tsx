import { useEffect, useState } from 'react'
import { Modal, Text, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { SafeAreaView } from 'react-native-safe-area-context'

import ThemedButton from '@components/buttons/ThemedButton'
import DropdownSheet from '@components/input/DropdownSheet'
import StringArrayEditor from '@components/input/StringArrayEditor'
import ThemedSwitch from '@components/input/ThemedSwitch'
import ThemedTextInput from '@components/input/ThemedTextInput'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'
import { SillyTavernPrompt, SillyTavernPromptRole } from '@lib/utils/SillyTavernPreset'

import { markerSourceLabels } from './constants'

const PromptEditModal = ({
    data,
    setData,
    onSave,
    enabled,
    setEnabled,
}: {
    data?: { prompt: SillyTavernPrompt; isNew: boolean }
    setData: (data?: { prompt: SillyTavernPrompt; isNew: boolean }) => void
    onSave: (prompt: SillyTavernPrompt, isNew: boolean) => void
    enabled?: boolean
    setEnabled: (enabled: boolean) => void
}) => {
    const { color, spacing } = Theme.useTheme()
    const [draft, setDraft] = useState<SillyTavernPrompt | undefined>(data?.prompt)

    useEffect(() => {
        setDraft(data?.prompt)
    }, [data])

    const roleOptions: SillyTavernPromptRole[] = ['system', 'user', 'assistant']
    const injectionOptions = [
        { label: 'Relative', value: 0 },
        { label: 'In-chat', value: 1 },
    ]

    return (
        <Modal visible={!!data} animationType="slide" onRequestClose={() => setData(undefined)}>
            <SafeAreaView
                edges={['bottom']}
                style={{
                    flex: 1,
                    backgroundColor: color.neutral._100,
                    padding: spacing.xl,
                }}>
                {draft && data && (
                    <KeyboardAwareScrollView
                        contentContainerStyle={{ rowGap: spacing.l, paddingBottom: spacing.xl }}>
                        <Text
                            style={{
                                color: color.text._100,
                                fontSize: 22,
                                fontWeight: '600',
                            }}>
                            {data.isNew ? 'New Prompt' : 'Edit Prompt'}
                        </Text>

                        <ThemedTextInput
                            label="Name"
                            value={draft.name}
                            onChangeText={(name) => setDraft({ ...draft, name })}
                        />

                        <ThemedTextInput
                            label="Identifier"
                            value={draft.identifier}
                            editable={data.isNew}
                            onChangeText={(identifier) => setDraft({ ...draft, identifier })}
                        />

                        <DropdownSheet
                            selected={draft.role ?? 'system'}
                            data={roleOptions}
                            labelExtractor={(item) => item}
                            onChangeValue={(role) => setDraft({ ...draft, role })}
                            modalTitle="Prompt Role"
                        />

                        {!!markerSourceLabels[draft.identifier] && (
                            <Text style={{ color: color.primary._700 }}>
                                {markerSourceLabels[draft.identifier]}
                            </Text>
                        )}

                        <ThemedTextInput
                            label="Content"
                            value={draft.content ?? ''}
                            onChangeText={(content) => setDraft({ ...draft, content })}
                            numberOfLines={12}
                            multiline
                        />

                        {enabled !== undefined && (
                            <ThemedSwitch
                                label="Enabled in Current Profile"
                                value={enabled}
                                onChangeValue={setEnabled}
                            />
                        )}

                        <ThemedSwitch
                            label="Marker"
                            value={!!draft.marker}
                            onChangeValue={(marker) => setDraft({ ...draft, marker })}
                        />
                        <ThemedSwitch
                            label="System Prompt"
                            value={!!draft.system_prompt}
                            onChangeValue={(system_prompt) => setDraft({ ...draft, system_prompt })}
                        />
                        <ThemedSwitch
                            label="Preserve Prompt Enabled Flag"
                            value={draft.enabled !== false}
                            onChangeValue={(enabled) => setDraft({ ...draft, enabled })}
                        />
                        <DropdownSheet
                            selected={
                                injectionOptions.find(
                                    (item) => item.value === (draft.injection_position ?? 0)
                                ) ?? injectionOptions[0]
                            }
                            data={injectionOptions}
                            labelExtractor={(item) => item.label}
                            onChangeValue={(item) =>
                                setDraft({ ...draft, injection_position: item.value })
                            }
                            modalTitle="Injection Position"
                        />

                        <ThemedTextInput
                            label="Injection Depth"
                            value={`${draft.injection_depth ?? 4}`}
                            keyboardType="number-pad"
                            onChangeText={(value) =>
                                setDraft({ ...draft, injection_depth: parseInt(value) || 0 })
                            }
                        />
                        <ThemedTextInput
                            label="Injection Order"
                            value={`${draft.injection_order ?? 100}`}
                            keyboardType="number-pad"
                            onChangeText={(value) =>
                                setDraft({ ...draft, injection_order: parseInt(value) || 0 })
                            }
                        />
                        <ThemedSwitch
                            label="Forbid Overrides"
                            value={!!draft.forbid_overrides}
                            onChangeValue={(forbid_overrides) =>
                                setDraft({ ...draft, forbid_overrides })
                            }
                        />
                        <StringArrayEditor
                            label="Injection Triggers"
                            value={draft.injection_trigger ?? []}
                            setValue={(injection_trigger) =>
                                setDraft({ ...draft, injection_trigger })
                            }
                        />

                        <View style={{ flexDirection: 'row', columnGap: spacing.m }}>
                            <ThemedButton
                                label="Cancel"
                                variant="secondary"
                                onPress={() => setData(undefined)}
                            />
                            <ThemedButton
                                label="Save"
                                iconName="save"
                                onPress={() => {
                                    if (!draft.name.trim() || !draft.identifier.trim()) {
                                        Logger.warnToast('Name and identifier are required.')
                                        return
                                    }
                                    onSave(draft, data.isNew)
                                }}
                            />
                        </View>
                    </KeyboardAwareScrollView>
                )}
            </SafeAreaView>
        </Modal>
    )
}

export default PromptEditModal
