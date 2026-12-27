import { getDocumentAsync } from 'expo-document-picker'
import { useState } from 'react'
import { Modal, ScrollView, Text, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useShallow } from 'zustand/react/shallow'

import ThemedButton from '@components/buttons/ThemedButton'
import DropdownSheet from '@components/input/DropdownSheet'
import ThemedTextInput from '@components/input/ThemedTextInput'
import Alert from '@components/views/Alert'
import ContextMenu from '@components/views/ContextMenu'
import HeaderButton from '@components/views/HeaderButton'
import HeaderTitle from '@components/views/HeaderTitle'
import InputSheet from '@components/views/InputSheet'
import { useAsyncLiveQuery } from '@lib/hooks/AsyncLiveQuery'
import useAutosave from '@lib/hooks/AutoSave'
import { Instructs, InstructType } from '@lib/state/Instructs'
import { Logger } from '@lib/state/Logger'
import { SamplersManager } from '@lib/state/SamplerState'
import { Theme } from '@lib/theme/ThemeManager'
import { readStringAsync, saveStringToDownload } from '@lib/utils/File'
import { promptVariableReference } from '@lib/utils/PromptVariables'
import {
    mapSillyTavernPresetToSamplerConfig,
    parseSillyTavernOpenAIPreset,
    serializeSillyTavernPreset,
} from '@lib/utils/SillyTavernPreset'

import SillyTavernEditor from './SillyTavernEditor'

const noInstructs: { id: number; name: string }[] = []

const FormattingManager = () => {
    const { currentInstruct, loadInstruct, setCurrentInstruct } = Instructs.useInstruct(
        useShallow((state) => ({
            currentInstruct: state.data,
            loadInstruct: state.load,
            setCurrentInstruct: state.setData,
        }))
    )
    const instructID = currentInstruct?.id
    const { color, spacing, borderRadius } = Theme.useTheme()
    const { data } = useAsyncLiveQuery(
        'instructs:list',
        Instructs.db.query.instructListQuery,
        ['instructs'],
        noInstructs
    )
    const instructList = data
    const selectedItem = data.filter((item) => item.id === instructID)?.[0]
    const { samplerConfigs, addSamplerConfigInactive } = SamplersManager.useSamplerStore(
        useShallow((state) => ({
            samplerConfigs: state.configList,
            addSamplerConfigInactive: state.addSamplerConfigInactive,
        }))
    )
    const [showNewInstruct, setShowNewInstruct] = useState<boolean>(false)
    const [showPromptVariables, setShowPromptVariables] = useState<boolean>(false)

    const handleSaveInstruct = (log: boolean) => {
        if (currentInstruct && instructID)
            Instructs.db.mutate.updateInstruct(instructID, currentInstruct)
    }

    const activatePairedSampler = (instruct?: InstructType) => {
        if (instruct?.format_mode !== 'sillytavern_openai' || !instruct.paired_sampler_name) return
        SamplersManager.setConfigByName(instruct.paired_sampler_name)
    }

    const handleLoadInstruct = async (id: number) => {
        if (id === instructID) return
        const nextInstruct = await Instructs.db.query.instruct(id)
        await loadInstruct(id)
        activatePairedSampler(nextInstruct)
    }

    const handleRegenerateDefaults = () => {
        Alert.alert({
            title: `Regenerate Default Instructs`,
            description: `Are you sure you want to regenerate default Instructs'?`,
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Regenerate Default Presets',
                    onPress: async () => {
                        await Instructs.generateInitialDefaults()
                    },
                },
            ],
        })
    }

    const handleExportPreset = async () => {
        if (!instructID) return
        const name = (currentInstruct?.name ?? 'Default') + '.json'
        try {
            const filename = await saveStringToDownload(
                JSON.stringify(currentInstruct),
                name,
                'utf8'
            )
            Logger.infoToast(`Saved "${filename}" to Downloads`)
        } catch (error) {
            Logger.errorToast('Failed to export prompt preset')
            Logger.error(`Prompt preset export failed: ${error}`)
        }
    }

    const handleExportSillyTavernPreset = async () => {
        if (!currentInstruct || currentInstruct.format_mode !== 'sillytavern_openai') return
        const name = (currentInstruct.name ?? 'Prompt Preset') + '.json'
        try {
            const filename = await saveStringToDownload(
                serializeSillyTavernPreset(currentInstruct),
                name,
                'utf8'
            )
            Logger.infoToast(`Saved "${filename}" to Downloads`)
        } catch (error) {
            Logger.errorToast('Failed to export SillyTavern preset')
            Logger.error(`SillyTavern preset export failed: ${error}`)
        }
    }

    const handleImportSillyTavernPreset = async () => {
        try {
            const result = await getDocumentAsync({ type: ['application/json', 'application/*'] })
            if (result.canceled) return
            const [asset] = result.assets
            if (!asset.name.match(/\.(json|settings)$/i)) {
                Logger.errorToast('Invalid File Type!')
                return
            }

            const raw = await readStringAsync(asset.uri)
            const preset = parseSillyTavernOpenAIPreset(raw)
            const baseName = asset.name.replace(/\.(json|settings)$/i, '').replaceAll('_', ' ')
            const { instructName, samplerName } = getUniqueSillyTavernNames(
                baseName,
                instructList.map((item) => item.name),
                samplerConfigs.map((item) => item.name)
            )

            addSamplerConfigInactive({
                name: samplerName,
                data: mapSillyTavernPresetToSamplerConfig(preset),
            })
            const newid = await Instructs.db.mutate.createSillyTavernPreset({
                name: instructName,
                preset: preset,
                pairedSamplerName: samplerName,
            })
            await loadInstruct(newid)
            SamplersManager.setConfigByName(samplerName)
            Logger.infoToast(
                `Imported ${preset.prompts.length} prompts. Active order: ${preset.prompt_order.find((profile) => `${profile.character_id}` !== '100000')?.character_id ?? preset.prompt_order[0]?.character_id ?? 'none'}`
            )
        } catch (e) {
            Logger.errorToast(`Failed to import prompt preset: ${e}`)
        }
    }

    const handleDeletePreset = () => {
        if (instructList.length === 1) {
            Logger.warnToast(`Cannot delete last Instruct preset.`)
            return
        }

        Alert.alert({
            title: `Delete Config`,
            description: `Are you sure you want to delete '${currentInstruct?.name}'?`,
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Delete Instruct',
                    onPress: async () => {
                        if (!instructID) return
                        const leftover = data.filter((item) => item.id !== instructID)
                        if (leftover.length === 0) {
                            Logger.warnToast('Cannot delete last instruct')
                            return
                        }
                        Instructs.db.mutate.deleteInstruct(instructID)
                        loadInstruct(leftover[0].id)
                    },
                    type: 'warning',
                },
            ],
        })
    }

    const headerRight = () => (
        <ContextMenu
            triggerIcon="setting"
            triggerIconSize={24}
            placement="bottom"
            buttons={[
                {
                    label: 'Create Config',
                    icon: 'file-add',
                    onPress: (close) => {
                        setShowNewInstruct(true)

                        close()
                    },
                },
                {
                    label: 'Export Config',
                    icon: 'download',
                    onPress: (close) => {
                        handleExportPreset()
                        close()
                    },
                },
                {
                    label: 'Import Prompt Preset',
                    icon: 'import',
                    onPress: (close) => {
                        handleImportSillyTavernPreset()
                        close()
                    },
                },
                ...(currentInstruct?.format_mode === 'sillytavern_openai'
                    ? [
                          {
                              label: 'Export Prompt Preset',
                              icon: 'export' as const,
                              onPress: (close: () => void) => {
                                  handleExportSillyTavernPreset()
                                  close()
                              },
                          },
                      ]
                    : []),
                {
                    label: 'Delete Config',
                    icon: 'delete',
                    onPress: (close) => {
                        handleDeletePreset()
                        close()
                    },
                    variant: 'warning',
                },
                {
                    label: 'Regenerate Default',
                    icon: 'reload',
                    onPress: (close) => {
                        handleRegenerateDefaults()
                        close()
                    },
                },
            ]}
        />
    )

    useAutosave({ data: currentInstruct, onSave: () => handleSaveInstruct(false), interval: 1000 })

    if (currentInstruct)
        return (
            <SafeAreaView
                edges={['bottom']}
                key={currentInstruct.id}
                style={{
                    marginVertical: spacing.xl,
                    flex: 1,
                }}>
                <HeaderTitle title="Prompt Presets" />
                <HeaderButton headerRight={headerRight} />
                <View>
                    <Modal
                        visible={showPromptVariables}
                        animationType="slide"
                        onRequestClose={() => setShowPromptVariables(false)}>
                        <SafeAreaView
                            edges={['bottom']}
                            style={{
                                flex: 1,
                                backgroundColor: color.neutral._100,
                                paddingHorizontal: spacing.xl2,
                                paddingTop: spacing.xl2,
                            }}>
                            <Text
                                style={{
                                    color: color.text._100,
                                    fontSize: 24,
                                    fontWeight: '600',
                                    marginBottom: spacing.xl,
                                }}>
                                Prompt Variables
                            </Text>
                            <ScrollView
                                contentContainerStyle={{
                                    paddingBottom: spacing.xl3,
                                    rowGap: spacing.m,
                                }}>
                                {promptVariableReference.map((item) => (
                                    <View
                                        key={item.name}
                                        style={{
                                            borderColor: color.neutral._400,
                                            borderWidth: 1,
                                            borderRadius: borderRadius.m,
                                            padding: spacing.l,
                                        }}>
                                        <Text
                                            style={{
                                                color: color.primary._700,
                                                fontWeight: '600',
                                                marginBottom: spacing.s,
                                            }}>
                                            {item.name}
                                        </Text>
                                        <Text style={{ color: color.text._300 }}>
                                            {item.description}
                                        </Text>
                                    </View>
                                ))}
                            </ScrollView>
                            <ThemedButton
                                label="Done"
                                iconName="check"
                                onPress={() => setShowPromptVariables(false)}
                                buttonStyle={{ marginBottom: spacing.xl }}
                            />
                        </SafeAreaView>
                    </Modal>
                    <InputSheet
                        title="New Instruct Preset"
                        visible={showNewInstruct}
                        setVisible={setShowNewInstruct}
                        verifyText={(text) =>
                            instructList.some((item) => item.name === text)
                                ? 'Config already exists'
                                : ''
                        }
                        onConfirm={(text) => {
                            if (instructList.some((item) => item.name === text)) {
                                Logger.warnToast(`Config name already exists.`)
                                return
                            }
                            if (!currentInstruct) return

                            Instructs.db.mutate
                                .createInstruct({ ...currentInstruct, name: text })
                                .then(async (newid) => {
                                    Logger.infoToast(`Config created.`)
                                    await loadInstruct(newid)
                                })
                        }}
                    />
                </View>

                <View
                    style={{
                        paddingHorizontal: spacing.xl,
                        marginTop: spacing.xl,
                        paddingBottom: spacing.l,
                        flexDirection: 'row',
                        alignItems: 'center',
                        columnGap: spacing.m,
                    }}>
                    <DropdownSheet
                        containerStyle={{ flex: 1 }}
                        selected={selectedItem}
                        data={instructList}
                        labelExtractor={(item) => item.name}
                        onChangeValue={(item) => {
                            handleLoadInstruct(item.id)
                        }}
                        modalTitle="Select Config"
                        search
                    />
                    <ThemedButton
                        iconName="save"
                        iconSize={28}
                        variant="tertiary"
                        onPress={() => handleSaveInstruct(true)}
                    />
                </View>

                <KeyboardAwareScrollView
                    showsVerticalScrollIndicator={false}
                    style={{
                        flex: 1,
                        marginTop: 16,
                    }}
                    contentContainerStyle={{
                        rowGap: spacing.xl,
                        paddingHorizontal: spacing.xl,
                    }}>
                    {currentInstruct.format_mode === 'sillytavern_openai' ? (
                        <SillyTavernEditor
                            instruct={currentInstruct}
                            setInstruct={setCurrentInstruct}
                        />
                    ) : (
                        <>
                            <ThemedTextInput
                                label="System Prompt"
                                value={currentInstruct.system_prompt}
                                onChangeText={(text) => {
                                    setCurrentInstruct({
                                        ...currentInstruct,
                                        system_prompt: text,
                                    })
                                }}
                                numberOfLines={5}
                                multiline
                            />

                            <ThemedTextInput
                                label="Impersonation Prompt"
                                value={currentInstruct.impersonation_prompt}
                                onChangeText={(text) => {
                                    setCurrentInstruct({
                                        ...currentInstruct,
                                        impersonation_prompt: text,
                                    })
                                }}
                                numberOfLines={4}
                                multiline
                            />

                            <ThemedTextInput
                                label="Greeting Generation Prompt"
                                value={currentInstruct.greeting_generation_prompt}
                                onChangeText={(text) => {
                                    setCurrentInstruct({
                                        ...currentInstruct,
                                        greeting_generation_prompt: text,
                                    })
                                }}
                                numberOfLines={6}
                                multiline
                            />

                            <ThemedTextInput
                                label="Character Generation Prompt"
                                value={currentInstruct.character_generation_prompt}
                                onChangeText={(text) => {
                                    setCurrentInstruct({
                                        ...currentInstruct,
                                        character_generation_prompt: text,
                                    })
                                }}
                                numberOfLines={8}
                                multiline
                            />

                            <ThemedTextInput
                                label="Character Revision Prompt"
                                value={currentInstruct.character_revision_prompt}
                                onChangeText={(text) => {
                                    setCurrentInstruct({
                                        ...currentInstruct,
                                        character_revision_prompt: text,
                                    })
                                }}
                                numberOfLines={7}
                                multiline
                            />

                            <ThemedButton
                                label="Prompt Variables"
                                iconName="info-circle"
                                variant="secondary"
                                onPress={() => setShowPromptVariables(true)}
                            />

                            <ThemedTextInput
                                label="System Prompt Format"
                                value={currentInstruct.system_prompt_format}
                                onChangeText={(text) => {
                                    setCurrentInstruct({
                                        ...currentInstruct,
                                        system_prompt_format: text,
                                    })
                                }}
                                numberOfLines={3}
                                multiline
                            />
                            <View style={{ flexDirection: 'row', columnGap: spacing.m }}>
                                <ThemedTextInput
                                    label="System Prefix"
                                    value={currentInstruct.system_prefix}
                                    onChangeText={(text) => {
                                        setCurrentInstruct({
                                            ...currentInstruct,
                                            system_prefix: text,
                                        })
                                    }}
                                    numberOfLines={5}
                                    multiline
                                />
                                <ThemedTextInput
                                    label="System Suffix"
                                    value={currentInstruct.system_suffix}
                                    onChangeText={(text) => {
                                        setCurrentInstruct({
                                            ...currentInstruct,
                                            system_suffix: text,
                                        })
                                    }}
                                    numberOfLines={5}
                                    multiline
                                />
                            </View>
                            <View style={{ flexDirection: 'row', columnGap: spacing.m }}>
                                <ThemedTextInput
                                    label="Input Prefix"
                                    value={currentInstruct.input_prefix}
                                    onChangeText={(text) => {
                                        setCurrentInstruct({
                                            ...currentInstruct,
                                            input_prefix: text,
                                        })
                                    }}
                                    numberOfLines={5}
                                    multiline
                                />
                                <ThemedTextInput
                                    label="Input Suffix"
                                    value={currentInstruct.input_suffix}
                                    onChangeText={(text) => {
                                        setCurrentInstruct({
                                            ...currentInstruct,
                                            input_suffix: text,
                                        })
                                    }}
                                    numberOfLines={5}
                                    multiline
                                />
                            </View>
                            <View style={{ flexDirection: 'row', columnGap: spacing.m }}>
                                <ThemedTextInput
                                    label="Output Prefix"
                                    value={currentInstruct.output_prefix}
                                    onChangeText={(text) => {
                                        setCurrentInstruct({
                                            ...currentInstruct,
                                            output_prefix: text,
                                        })
                                    }}
                                    numberOfLines={5}
                                    multiline
                                />
                                <ThemedTextInput
                                    label="Output Suffix"
                                    value={currentInstruct.output_suffix}
                                    onChangeText={(text) => {
                                        setCurrentInstruct({
                                            ...currentInstruct,
                                            output_suffix: text,
                                        })
                                    }}
                                    numberOfLines={5}
                                    multiline
                                />
                            </View>

                            <View style={{ flexDirection: 'row' }}>
                                <ThemedTextInput
                                    label="Last Output Prefix"
                                    value={currentInstruct.last_output_prefix}
                                    onChangeText={(text) => {
                                        setCurrentInstruct({
                                            ...currentInstruct,
                                            last_output_prefix: text,
                                        })
                                    }}
                                    numberOfLines={5}
                                    multiline
                                />
                            </View>

                            {/* @TODO: Macros are always replaced - people may want this to be changed
                            <CheckboxTitle
                                name="Replace Macro In Sequences"
                                varname="macro"
                                body={currentInstruct}
                                setValue={setCurrentInstruct}
                            />
                            */}

                            {/*  Groups are not implemented - leftover from ST
                            <CheckboxTitle
                                name="Force for Groups and Personas"
                                varname="names_force_groups"
                                body={currentInstruct}
                                setValue={setCurrentInstruct}
                            />
                            */}
                            {/* Activates Instruct when model is loaded with specific name that matches regex
                    
                            <TextBox
                                name="Activation Regex"
                                varname="activation_regex"
                                body={currentInstruct}
                                setValue={setCurrentInstruct}
                            />*/}
                            {/*    User Alignment Messages may be needed in future, might be removed on CCv3
                            <TextBox
                                name="User Alignment"
                                varname="user_alignment_message"
                                body={currentInstruct}
                                setValue={setCurrentInstruct}
                                multiline
                            />*/}
                        </>
                    )}
                </KeyboardAwareScrollView>
            </SafeAreaView>
        )
}

const getUniqueSillyTavernNames = (
    baseName: string,
    instructNames: string[],
    samplerNames: string[]
) => {
    let suffix = 1
    while (true) {
        const suffixText = suffix === 1 ? '' : ` (${suffix})`
        const instructName = `${baseName}${suffixText}`
        const samplerName = `${baseName} (Sampler)${suffixText}`
        if (!instructNames.includes(instructName) && !samplerNames.includes(samplerName)) {
            return { instructName, samplerName }
        }
        suffix++
    }
}

export default FormattingManager
