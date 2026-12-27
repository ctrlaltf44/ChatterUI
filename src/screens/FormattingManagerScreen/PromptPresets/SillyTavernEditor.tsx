import { randomUUID } from 'expo-crypto'
import { useState } from 'react'
import { Modal, PanResponder, Text, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useShallow } from 'zustand/react/shallow'

import ThemedButton from '@components/buttons/ThemedButton'
import DropdownSheet from '@components/input/DropdownSheet'
import ThemedTextInput from '@components/input/ThemedTextInput'
import { InstructType } from '@lib/state/Instructs'
import { SamplersManager } from '@lib/state/SamplerState'
import { Theme } from '@lib/theme/ThemeManager'
import {
    normalizeSillyTavernPreset,
    parseSillyTavernJSONFields,
    SILLYTAVERN_BUILT_IN_IDENTIFIERS,
    SillyTavernOpenAIPreset,
    SillyTavernPrompt,
} from '@lib/utils/SillyTavernPreset'

import { PROMPT_ROW_DRAG_HEIGHT, PROMPT_ROW_GAP } from './constants'
import PromptEditModal from './PromptEditModal'
import PromptOrderRow from './PromptOrderRow'
import SillyTavernSettingsEditor from './SillyTavernSettingsEditor'

const SillyTavernEditor = ({
    instruct,
    setInstruct,
}: {
    instruct: InstructType
    setInstruct: (instruct: InstructType) => void
}) => {
    const { color, spacing } = Theme.useTheme()
    const preset = parseSillyTavernJSONFields(instruct)
    const [editingPrompt, setEditingPrompt] = useState<{
        prompt: SillyTavernPrompt
        isNew: boolean
    }>()
    const [showPresetSettings, setShowPresetSettings] = useState(false)

    const activeProfile =
        preset.prompt_order.find(
            (profile) => `${profile.character_id}` === instruct.sillytavern_active_order_id
        ) ?? preset.prompt_order[0]

    const promptMap = new Map(preset.prompts.map((prompt) => [prompt.identifier, prompt]))
    const activeOrder = activeProfile?.order ?? []

    const samplerNames = SamplersManager.useSamplerStore(
        useShallow((state) => state.configList.map((item) => item.name))
    )
    const samplerOptions = [
        { name: '', label: 'None (use selected sampler)' },
        ...samplerNames.map((name) => ({ name: name, label: name })),
    ]

    const savePreset = (nextPreset: SillyTavernOpenAIPreset, activeOrderId?: string) => {
        const normalized = normalizeSillyTavernPreset({
            ...nextPreset.settings,
            prompts: nextPreset.prompts,
            prompt_order: nextPreset.prompt_order,
        })
        const impersonationPrompt =
            typeof normalized.settings.impersonation_prompt === 'string'
                ? normalized.settings.impersonation_prompt
                : instruct.impersonation_prompt
        setInstruct({
            ...instruct,
            sillytavern_settings_json: JSON.stringify(normalized.settings),
            sillytavern_prompts_json: JSON.stringify(normalized.prompts),
            sillytavern_prompt_order_json: JSON.stringify(normalized.prompt_order),
            sillytavern_active_order_id:
                activeOrderId ?? instruct.sillytavern_active_order_id ?? '',
            impersonation_prompt: impersonationPrompt,
        })
    }

    const updateSetting = (key: string, value: unknown) => {
        savePreset({
            ...preset,
            settings: {
                ...preset.settings,
                [key]: value,
            },
        })
    }

    const updatePrompt = (updated: SillyTavernPrompt, isNew: boolean) => {
        const prompts = isNew
            ? [...preset.prompts, updated]
            : preset.prompts.map((prompt) =>
                  prompt.identifier === updated.identifier ? updated : prompt
              )
        const prompt_order = isNew
            ? preset.prompt_order.map((profile) =>
                  `${profile.character_id}` === `${activeProfile?.character_id}`
                      ? {
                            ...profile,
                            order: [
                                ...profile.order,
                                { identifier: updated.identifier, enabled: true },
                            ],
                        }
                      : profile
              )
            : preset.prompt_order

        savePreset({ ...preset, prompts, prompt_order })
        setEditingPrompt(undefined)
    }

    const setEntryEnabled = (identifier: string, enabled: boolean) => {
        const prompts = enabled
            ? preset.prompts.map((prompt) =>
                  prompt.identifier === identifier ? { ...prompt, enabled: true } : prompt
              )
            : preset.prompts
        const prompt_order = preset.prompt_order.map((profile) => {
            if (`${profile.character_id}` !== `${activeProfile?.character_id}`) return profile
            const exists = profile.order.some((entry) => entry.identifier === identifier)
            return {
                ...profile,
                order: exists
                    ? profile.order.map((entry) =>
                          entry.identifier === identifier ? { ...entry, enabled } : entry
                      )
                    : [...profile.order, { identifier, enabled }],
            }
        })
        savePreset({ ...preset, prompts, prompt_order })
    }

    const setActiveOrder = (order: typeof activeOrder) => {
        if (!activeProfile) return
        const prompt_order = preset.prompt_order.map((profile) =>
            `${profile.character_id}` === `${activeProfile.character_id}`
                ? { ...profile, order: order }
                : profile
        )
        savePreset({ ...preset, prompt_order })
    }

    const movePromptToIndex = (identifier: string, targetIndex: number) => {
        if (!activeProfile) return
        const currentIndex = activeOrder.findIndex((entry) => entry.identifier === identifier)
        if (currentIndex === -1) return

        const clampedTarget = Math.max(0, Math.min(targetIndex, activeOrder.length - 1))
        if (currentIndex === clampedTarget) return

        const order = [...activeOrder]
        const [item] = order.splice(currentIndex, 1)
        order.splice(clampedTarget, 0, item)
        setActiveOrder(order)
    }

    const createPromptDragResponder = (identifier: string, index: number) => {
        return PanResponder.create({
            onStartShouldSetPanResponder: () => true,
            onMoveShouldSetPanResponder: () => true,
            onPanResponderRelease: (_, gesture) => {
                const offset = Math.round(gesture.dy / PROMPT_ROW_DRAG_HEIGHT)
                movePromptToIndex(identifier, index + offset)
            },
        })
    }

    const detachPrompt = (identifier: string) => {
        if (!activeProfile) return
        const prompt_order = preset.prompt_order.map((profile) =>
            `${profile.character_id}` === `${activeProfile.character_id}`
                ? {
                      ...profile,
                      order: profile.order.filter((entry) => entry.identifier !== identifier),
                  }
                : profile
        )
        savePreset({ ...preset, prompt_order })
    }

    const deletePrompt = (identifier: string) => {
        if (SILLYTAVERN_BUILT_IN_IDENTIFIERS.has(identifier)) {
            detachPrompt(identifier)
            return
        }
        savePreset({
            ...preset,
            prompts: preset.prompts.filter((prompt) => prompt.identifier !== identifier),
            prompt_order: preset.prompt_order.map((profile) => ({
                ...profile,
                order: profile.order.filter((entry) => entry.identifier !== identifier),
            })),
        })
    }

    const duplicatePrompt = (prompt: SillyTavernPrompt) => {
        const duplicate = {
            ...prompt,
            identifier: randomUUID(),
            name: `${prompt.name} Copy`,
            marker: false,
        }
        updatePrompt(duplicate, true)
    }

    const createPrompt = () => {
        setEditingPrompt({
            isNew: true,
            prompt: {
                identifier: randomUUID(),
                name: 'New Prompt',
                role: 'system',
                content: '',
                system_prompt: false,
                marker: false,
                injection_position: 0,
                injection_depth: 4,
                injection_order: 100,
                forbid_overrides: false,
                injection_trigger: [],
                enabled: true,
            },
        })
    }

    const activeProfileItems = activeOrder
        .map((entry, index) => ({
            entry: entry,
            prompt: promptMap.get(entry.identifier),
            index: index,
        }))
        .filter(
            (
                item
            ): item is {
                entry: { identifier: string; enabled: boolean }
                prompt: SillyTavernPrompt
                index: number
            } => !!item.prompt
        )

    return (
        <View style={{ rowGap: spacing.xl }}>
            <View style={{ flexDirection: 'row', alignItems: 'center', columnGap: spacing.m }}>
                <DropdownSheet
                    containerStyle={{ flex: 1 }}
                    selected={activeProfile}
                    data={preset.prompt_order}
                    labelExtractor={(item) => `${item.character_id}`}
                    onChangeValue={(profile) => {
                        savePreset(preset, `${profile.character_id}`)
                    }}
                    modalTitle="Active Order Profile"
                />
                <ThemedButton
                    iconName="setting"
                    variant="secondary"
                    onPress={() => setShowPresetSettings(true)}
                />
            </View>

            <ThemedButton label="New Prompt" iconName="plus" onPress={createPrompt} />

            {activeProfileItems.length === 0 && (
                <Text style={{ color: color.text._400 }}>
                    No prompts in this active order profile.
                </Text>
            )}

            <View style={{ rowGap: PROMPT_ROW_GAP }}>
                {activeProfileItems.map(({ entry, prompt, index }) => (
                    <PromptOrderRow
                        key={`${entry.identifier}-${index}`}
                        entry={entry}
                        prompt={prompt}
                        index={index}
                        onEdit={() => setEditingPrompt({ prompt: prompt, isNew: false })}
                        onToggle={(enabled) => setEntryEnabled(prompt.identifier, enabled)}
                        onDuplicate={() => duplicatePrompt(prompt)}
                        onDelete={() => deletePrompt(prompt.identifier)}
                        dragResponder={createPromptDragResponder(prompt.identifier, index)}
                    />
                ))}
            </View>

            <PromptEditModal
                data={editingPrompt}
                setData={setEditingPrompt}
                onSave={updatePrompt}
                enabled={
                    editingPrompt
                        ? activeProfile?.order.find(
                              (entry) => entry.identifier === editingPrompt.prompt.identifier
                          )?.enabled
                        : undefined
                }
                setEnabled={(enabled) => {
                    if (!editingPrompt) return
                    setEntryEnabled(editingPrompt.prompt.identifier, enabled)
                }}
            />

            <Modal
                visible={showPresetSettings}
                animationType="slide"
                onRequestClose={() => setShowPresetSettings(false)}>
                <SafeAreaView
                    edges={['top', 'bottom']}
                    style={{
                        flex: 1,
                        backgroundColor: color.neutral._100,
                    }}>
                    <View
                        style={{
                            flexDirection: 'row',
                            alignItems: 'center',
                            columnGap: spacing.m,
                            minHeight: 56,
                            paddingHorizontal: spacing.xl,
                            paddingBottom: spacing.m,
                        }}>
                        <ThemedButton
                            iconName="arrow-left"
                            variant="tertiary"
                            buttonStyle={{ width: 44, height: 44 }}
                            onPress={() => setShowPresetSettings(false)}
                        />
                        <Text
                            style={{
                                flex: 1,
                                color: color.text._100,
                                fontSize: 22,
                                fontWeight: '600',
                            }}>
                            Preset Settings
                        </Text>
                    </View>

                    <KeyboardAwareScrollView
                        showsVerticalScrollIndicator={false}
                        contentContainerStyle={{
                            rowGap: spacing.l,
                            paddingHorizontal: spacing.xl,
                            paddingBottom: spacing.xl,
                        }}>
                        <View style={{ rowGap: spacing.s }}>
                            <Text style={{ color: color.text._300 }}>Paired sampler</Text>
                            <DropdownSheet
                                selected={samplerOptions.find(
                                    (item) => item.name === (instruct.paired_sampler_name ?? '')
                                )}
                                data={samplerOptions}
                                labelExtractor={(item) => item.label}
                                onChangeValue={(item) =>
                                    setInstruct({ ...instruct, paired_sampler_name: item.name })
                                }
                                modalTitle="Paired Sampler"
                            />
                            <Text style={{ color: color.text._400 }}>
                                Samplers (temperature, top_p, max tokens...) used whenever this
                                preset is active
                            </Text>
                        </View>
                        <ThemedTextInput
                            label="Model Override"
                            description="Sends this model name instead of the connection's model while this preset is active. Leave empty to use the connection model."
                            value={
                                typeof preset.settings.chatterui_model_override === 'string'
                                    ? preset.settings.chatterui_model_override
                                    : ''
                            }
                            onChangeText={(text) => updateSetting('chatterui_model_override', text)}
                        />
                        <SillyTavernSettingsEditor
                            settings={preset.settings}
                            updateSetting={updateSetting}
                        />
                    </KeyboardAwareScrollView>
                </SafeAreaView>
            </Modal>
        </View>
    )
}

export default SillyTavernEditor
