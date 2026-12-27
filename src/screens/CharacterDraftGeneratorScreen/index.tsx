import { usePreventRemove } from '@react-navigation/core'
import * as DocumentPicker from 'expo-document-picker'
import { Redirect, useLocalSearchParams, useNavigation, useRouter } from 'expo-router'
import mime from 'mime/lite'
import { useEffect, useRef, useState } from 'react'
import { Text, View } from 'react-native'
import { KeyboardAwareScrollView } from 'react-native-keyboard-controller'
import { SafeAreaView } from 'react-native-safe-area-context'
import { useShallow } from 'zustand/react/shallow'

import ThemedButton from '@components/buttons/ThemedButton'
import QuickModelSelector from '@components/input/QuickModelSelector'
import ThemedTextInput from '@components/input/ThemedTextInput'
import Alert from '@components/views/Alert'
import HeaderTitle from '@components/views/HeaderTitle'
import { CharacterReferenceImage } from '@lib/engine/CharacterTaskChat'
import {
    CharacterTaskSession,
    CharacterTaskStage,
    generateCharacterDraft,
    reviseCharacterDraft,
} from '@lib/engine/Inference'
import { CharacterCardData, Characters } from '@lib/state/Characters'
import { useInference } from '@lib/state/Chat'
import { Logger } from '@lib/state/Logger'
import { Theme } from '@lib/theme/ThemeManager'
import {
    applyCharacterDraftUpdates,
    CharacterDraft,
    normalizeCharacterDraft,
    parsePartialCharacterDraftResponse,
    parsePartialCharacterDraftUpdateResponse,
} from '@lib/utils/CharacterDraft'
import { convertToFormatInstruct } from '@lib/utils/TextFormat'

import {
    cardToDraft,
    draftToExistingCard,
    DraftField,
    DraftHistory,
    DraftTask,
    DraftTaskTarget,
    buildNewCharacterBrief,
    formatDraftForReview,
    formatDraftUpdatesForReview,
    getMode,
    GreetingStyle,
    hasDraftUpdates,
    sameDraft,
    textFields,
} from './draftUtils'
import NewCharacterBrief from './NewCharacterBrief'
import { useStyles } from './styles'

const CharacterDraftGeneratorScreen = () => {
    const styles = useStyles()
    const { spacing } = Theme.useTheme()
    const router = useRouter()
    const navigation = useNavigation()
    const params = useLocalSearchParams<{ mode?: string; characterId?: string }>()
    const mode = getMode(params.mode)
    const sourceCharacterId = Number(params.characterId)
    const { setCurrentCard } = Characters.useCharacterStore(
        useShallow((state) => ({
            setCurrentCard: state.setCard,
        }))
    )
    const [sourceCard, setSourceCard] = useState<NonNullable<CharacterCardData> | undefined>()
    const [sourceDraft, setSourceDraft] = useState<CharacterDraft | undefined>()
    const [sourceName, setSourceName] = useState('')
    const [request, setRequest] = useState('')
    const [relationship, setRelationship] = useState('')
    const [premise, setPremise] = useState('')
    const [toneAndBoundaries, setToneAndBoundaries] = useState('')
    const [greetingCount, setGreetingCount] = useState(3)
    const [greetingStyle, setGreetingStyle] = useState<GreetingStyle>('distinct')
    const [referenceImage, setReferenceImage] = useState<CharacterReferenceImage | undefined>()
    const [sendReferenceImage, setSendReferenceImage] = useState(true)
    const [revision, setRevision] = useState('')
    const [rawOutput, setRawOutput] = useState('')
    const [alternateGreetings, setAlternateGreetings] = useState<string[]>([])
    const [alternateGreetingPreview, setAlternateGreetingPreview] = useState<string | undefined>()
    const [activeAlternateIndex, setActiveAlternateIndex] = useState(0)
    const [taskStage, setTaskStage] = useState<CharacterTaskStage | undefined>()
    const [generating, setGenerating] = useState(false)
    const [activeTaskTarget, setActiveTaskTarget] = useState<DraftTaskTarget | undefined>()
    const [retryTask, setRetryTask] = useState<DraftTask | undefined>()
    const [saved, setSaved] = useState(false)
    const [saving, setSaving] = useState(false)
    const [history, setHistory] = useState<DraftHistory>({ past: [], future: [] })
    const [previewDraft, setPreviewDraft] = useState<CharacterDraft | undefined>()
    const editStartRef = useRef<CharacterDraft | undefined>(undefined)
    const activeTaskRef = useRef<DraftTask | undefined>(undefined)
    const taskSessionRef = useRef<CharacterTaskSession | undefined>(undefined)

    const draft = history.present
    const reviewDraft = generating && previewDraft ? previewDraft : draft
    const canUndo = history.past.length > 0 && !generating
    const canRedo = history.future.length > 0 && !generating
    const primaryUsesRevision = mode === 'edit' || (mode === 'fork' && !!draft)
    const visibleAlternateGreetings = [...alternateGreetings]
    if (taskStage?.kind === 'alternate' && alternateGreetingPreview !== undefined) {
        visibleAlternateGreetings[taskStage.index] = alternateGreetingPreview
    }
    const activeAlternateGreeting = visibleAlternateGreetings[activeAlternateIndex] ?? ''
    const stageLabel =
        taskStage?.kind === 'alternate'
            ? `Alternate Greeting ${taskStage.index + 1} / ${taskStage.total}`
            : taskStage?.kind === 'handoff'
              ? 'Preparing Character Task'
              : taskStage?.kind === 'core'
                ? 'Core Card and First Greeting'
                : 'Latest Request'

    useEffect(() => {
        let disposed = false
        setSourceCard(undefined)
        setSourceDraft(undefined)
        setSourceName('')
        setRequest('')
        setRelationship('')
        setPremise('')
        setToneAndBoundaries('')
        setGreetingCount(3)
        setGreetingStyle('distinct')
        setReferenceImage(undefined)
        setSendReferenceImage(true)
        setRevision('')
        setRawOutput('')
        setAlternateGreetings([])
        setAlternateGreetingPreview(undefined)
        setActiveAlternateIndex(0)
        setTaskStage(undefined)
        setPreviewDraft(undefined)
        setRetryTask(undefined)
        setActiveTaskTarget(undefined)
        setGenerating(false)
        setSaved(false)
        setSaving(false)
        setHistory({ past: [], future: [] })
        activeTaskRef.current = undefined
        taskSessionRef.current = undefined

        if (mode === 'new' || !Number.isFinite(sourceCharacterId)) return
        Characters.db.query.card(sourceCharacterId).then((card) => {
            if (disposed) return
            if (!card) {
                Logger.errorToast('Could not load source character')
                return
            }
            const loadedDraft = cardToDraft(card)
            setSourceCard(card)
            setSourceDraft(loadedDraft)
            setSourceName(card.name)
            setAlternateGreetings(card.alternate_greetings.map((item) => item.greeting))
            if (mode === 'edit') {
                setHistory({
                    past: [],
                    present: loadedDraft,
                    future: [],
                })
            }
        })

        return () => {
            disposed = true
            if (!activeTaskRef.current) return
            Promise.resolve(useInference.getState().abortFunction()).catch((error) =>
                Logger.error('Character task reset cleanup failed: ' + error)
            )
        }
    }, [mode, sourceCharacterId])

    useEffect(() => {
        return () => {
            if (!activeTaskRef.current) return
            Promise.resolve(useInference.getState().abortFunction()).catch((error) =>
                Logger.error('Unmount generation cleanup failed: ' + error)
            )
        }
    }, [])

    usePreventRemove(!!draft && !saved, ({ data }) => {
        Alert.alert({
            title: 'Discard Character Draft',
            description: 'You have an unsaved generated character draft.',
            buttons: [
                { label: 'Cancel' },
                {
                    label: 'Discard',
                    onPress: () => navigation.dispatch(data.action),
                    type: 'warning',
                },
            ],
        })
    })

    const replaceDraft = (next: CharacterDraft) => {
        setHistory((current) => ({
            past: current.present ? [...current.past, current.present] : current.past,
            present: next,
            future: [],
        }))
    }

    const setDraftField = (field: DraftField, value: string) => {
        setRetryTask((current) => (current?.kind === 'revise' ? undefined : current))
        setHistory((current) => {
            if (!current.present) return current
            const next =
                field === 'tags'
                    ? {
                          ...current.present,
                          tags: value
                              .split(',')
                              .map((item) => item.trim())
                              .filter(Boolean),
                      }
                    : { ...current.present, [field]: value }
            return { ...current, present: normalizeCharacterDraft(next) }
        })
    }

    const setAlternateGreeting = (value: string) => {
        setRetryTask(undefined)
        setAlternateGreetings((current) => {
            const next = [...current]
            next[activeAlternateIndex] = value
            return next
        })
    }

    const commitManualEdit = () => {
        const before = editStartRef.current
        editStartRef.current = undefined
        setHistory((current) => {
            if (!before || !current.present || sameDraft(before, current.present)) return current
            const last = current.past[current.past.length - 1]
            return {
                past: sameDraft(last, before) ? current.past : [...current.past, before],
                present: current.present,
                future: [],
            }
        })
    }

    const handleUndo = () => {
        setRetryTask((current) => (current?.kind === 'revise' ? undefined : current))
        setHistory((current) => {
            const previous = current.past[current.past.length - 1]
            if (!previous || !current.present) return current
            return {
                past: current.past.slice(0, -1),
                present: previous,
                future: [current.present, ...current.future],
            }
        })
    }

    const handleRedo = () => {
        setRetryTask((current) => (current?.kind === 'revise' ? undefined : current))
        setHistory((current) => {
            const next = current.future[0]
            if (!next || !current.present) return current
            return {
                past: [...current.past, current.present],
                present: next,
                future: current.future.slice(1),
            }
        })
    }

    const pickReferenceImage = async () => {
        try {
            const result = await DocumentPicker.getDocumentAsync({
                copyToCacheDirectory: true,
                type: 'image/*',
            })
            if (result.canceled) return
            const asset = result.assets[0]
            if (asset.size && asset.size > 20 * 1024 * 1024) {
                Logger.warnToast('Choose an image smaller than 20 MB')
                return
            }
            setReferenceImage({
                uri: asset.uri,
                mimeType: asset.mimeType ?? mime.getType(asset.name) ?? 'image/png',
                name: asset.name || 'character-reference',
                size: asset.size ?? 0,
            })
        } catch (error) {
            Logger.errorToast('Could not select character image')
            Logger.error('Character reference image selection failed: ' + error)
        }
    }

    const runDraftTask = async (task: DraftTask) => {
        setRawOutput('')
        setAlternateGreetings(task.alternateGreetings)
        setPreviewDraft(undefined)
        setAlternateGreetingPreview(undefined)
        setTaskStage(undefined)
        setRetryTask(undefined)
        setActiveTaskTarget(task.target)
        setGenerating(true)
        activeTaskRef.current = task
        let latestSession = task.session
        const retainSession = (session: CharacterTaskSession) => {
            latestSession = session
            taskSessionRef.current = session
            activeTaskRef.current = {
                ...task,
                session: session,
            }
        }
        const handleStage = (stage: CharacterTaskStage) => {
            setTaskStage(stage)
            setRawOutput('')
            setAlternateGreetingPreview(undefined)
            if (stage.kind === 'alternate') setActiveAlternateIndex(stage.index)
        }
        const handleAlternateGreetingData = (index: number, text: string) => {
            setActiveAlternateIndex(index)
            setAlternateGreetingPreview(convertToFormatInstruct(text))
        }
        const handleAlternateGreetingEnd = (index: number, text: string) => {
            const formatted = convertToFormatInstruct(text)
            setAlternateGreetings((current) => {
                const next = [...current]
                next[index] = formatted
                return next
            })
            setAlternateGreetingPreview(formatted)
        }
        const handleError = (_error: unknown, raw?: string) => {
            if (raw !== undefined) setRawOutput(raw)
            setPreviewDraft(undefined)
            setAlternateGreetingPreview(undefined)
            setTaskStage(undefined)
            setActiveTaskTarget(undefined)
            setGenerating(false)
            setRetryTask({
                ...task,
                session: latestSession,
            })
            activeTaskRef.current = undefined
        }

        const commonCallbacks = {
            alternateGreetings: task.alternateGreetings,
            onSession: retainSession,
            onStage: handleStage,
            onRawData: setRawOutput,
            onAlternateGreetingData: handleAlternateGreetingData,
            onAlternateGreetingEnd: handleAlternateGreetingEnd,
            onError: handleError,
        }

        const started =
            task.kind === 'generate'
                ? await generateCharacterDraft({
                      ...commonCallbacks,
                      mode: task.mode,
                      userPrompt: task.userPrompt,
                      sourceDraft: task.sourceDraft,
                      sourceCard: sourceCard,
                      session: task.session,
                      referenceImage: task.referenceImage,
                      onData: (raw) => {
                          const preview = parsePartialCharacterDraftResponse(raw)
                          if (hasDraftUpdates(preview))
                              setPreviewDraft(
                                  formatDraftForReview(normalizeCharacterDraft(preview))
                              )
                      },
                      onCoreEnd: (next) => setPreviewDraft(formatDraftForReview(next)),
                      onEnd: (next, _raw, sessionMessages, generatedGreetings) => {
                          const reviewed = formatDraftForReview(next)
                          const formattedGreetings = generatedGreetings.map(convertToFormatInstruct)
                          taskSessionRef.current = {
                              messages: sessionMessages,
                              draft: reviewed,
                              greetings: formattedGreetings,
                              cardAttached: true,
                          }
                          replaceDraft(reviewed)
                          setAlternateGreetings(formattedGreetings)
                          if (task.mode === 'fork') setRequest('')
                          setPreviewDraft(undefined)
                          setAlternateGreetingPreview(undefined)
                          setTaskStage(undefined)
                          setActiveTaskTarget(undefined)
                          setGenerating(false)
                          activeTaskRef.current = undefined
                      },
                  })
                : await reviseCharacterDraft({
                      ...commonCallbacks,
                      draft: task.draft,
                      instruction: task.instruction,
                      sourceCard: sourceCard,
                      session: task.session,
                      onData: (raw) => {
                          const preview = formatDraftUpdatesForReview(
                              parsePartialCharacterDraftUpdateResponse(raw)
                          )
                          if (hasDraftUpdates(preview))
                              setPreviewDraft(
                                  formatDraftForReview(
                                      applyCharacterDraftUpdates(task.draft, preview)
                                  )
                              )
                      },
                      onCoreEnd: (next) => setPreviewDraft(formatDraftForReview(next)),
                      onEnd: (updates, _raw, sessionMessages, generatedGreetings) => {
                          const next = applyCharacterDraftUpdates(
                              task.draft,
                              formatDraftUpdatesForReview(updates)
                          )
                          const formattedGreetings = generatedGreetings.map(convertToFormatInstruct)
                          taskSessionRef.current = {
                              messages: sessionMessages,
                              draft: next,
                              greetings: formattedGreetings,
                              cardAttached: true,
                          }
                          replaceDraft(next)
                          setAlternateGreetings(formattedGreetings)
                          if (task.clearRequest) setRequest('')
                          else setRevision('')
                          setPreviewDraft(undefined)
                          setAlternateGreetingPreview(undefined)
                          setTaskStage(undefined)
                          setActiveTaskTarget(undefined)
                          setGenerating(false)
                          activeTaskRef.current = undefined
                      },
                  })

        if (!started) {
            setTaskStage(undefined)
            setActiveTaskTarget(undefined)
            setGenerating(false)
            activeTaskRef.current = undefined
        }
    }

    const handleGenerate = async () => {
        if (mode === 'new' && !request.trim()) {
            Logger.warnToast('Describe the character first')
            return
        }
        if (mode !== 'new' && !sourceDraft) {
            Logger.warnToast('Source character is still loading')
            return
        }
        if (primaryUsesRevision || mode === 'fork') {
            // Fork and edit both run through the revision engine so the model
            // patches the existing card instead of regenerating all of it.
            // Fork applies the patch to a copy; the original is never touched.
            const baseDraft = draft ?? sourceDraft
            if (!baseDraft) return
            if (!request.trim()) {
                Logger.warnToast('Tell the AI what to change')
                return
            }
            await runDraftTask({
                kind: 'revise',
                target: 'primary',
                draft: baseDraft,
                instruction: request,
                clearRequest: true,
                alternateGreetings: alternateGreetings,
                session: taskSessionRef.current,
            })
            return
        }

        const requestedGreetingCount = greetingCount
        const userPrompt = buildNewCharacterBrief({
            request: request,
            relationship: relationship,
            premise: premise,
            toneAndBoundaries: toneAndBoundaries,
            greetingCount: requestedGreetingCount,
            greetingStyle: greetingStyle,
            hasReferenceImage: !!referenceImage && sendReferenceImage,
        })

        await runDraftTask({
            kind: 'generate',
            target: 'primary',
            mode: mode,
            userPrompt: userPrompt,
            referenceImage: sendReferenceImage ? referenceImage : undefined,
            alternateGreetings: Array.from({ length: requestedGreetingCount - 1 }, () => ''),
        })
    }

    const handleApplyRevision = async () => {
        if (!draft) return
        if (!revision.trim()) {
            Logger.warnToast('Tell the AI what to change')
            return
        }
        await runDraftTask({
            kind: 'revise',
            target: 'revision',
            draft: draft,
            instruction: revision,
            clearRequest: false,
            alternateGreetings: alternateGreetings,
            session: taskSessionRef.current,
        })
    }

    const handleStop = async () => {
        if (!generating) return
        const stoppedTask = activeTaskRef.current
        try {
            await Promise.resolve(useInference.getState().abortFunction())
        } catch (error) {
            Logger.error('Stop generation failed: ' + error)
        } finally {
            setPreviewDraft(undefined)
            setAlternateGreetingPreview(undefined)
            setTaskStage(undefined)
            setRetryTask(stoppedTask)
            setActiveTaskTarget(undefined)
            setGenerating(false)
            activeTaskRef.current = undefined
        }
    }

    const handleRetry = async (target: DraftTaskTarget) => {
        if (!retryTask || retryTask.target !== target || generating) return
        await runDraftTask(retryTask)
    }

    const handleCancel = () => {
        if (generating)
            Promise.resolve(useInference.getState().abortFunction()).catch((error) =>
                Logger.error('Cancel generation failed: ' + error)
            )
        router.back()
    }

    const handleSave = async () => {
        if (!draft || saving) return
        if (!draft.name.trim()) {
            Logger.warnToast('Name cannot be empty')
            return
        }

        setSaving(true)
        try {
            if (mode === 'edit') {
                if (!sourceCard || !Number.isFinite(sourceCharacterId)) {
                    Logger.errorToast('Could not update source character')
                    return
                }
                const updated = await Characters.db.mutate.updateCard(
                    draftToExistingCard(draft, sourceCard, alternateGreetings),
                    sourceCharacterId
                )
                if (!updated) {
                    Logger.errorToast('Failed to update character')
                    return
                }
                await setCurrentCard(sourceCharacterId)
                setSaved(true)
                Logger.infoToast('Character updated')
                setTimeout(() => router.replace('/characters/edit'), 0)
                return
            }

            const created = await Characters.db.mutate.createCardFromDraft({
                draft: draft,
                alternateGreetings: alternateGreetings,
                sourceCharacterId: mode === 'fork' ? sourceCharacterId : undefined,
                imageUri: mode === 'new' ? referenceImage?.uri : undefined,
            })
            if (!created?.id) {
                Logger.errorToast('Failed to save character')
                return
            }
            await setCurrentCard(created.id)
            setSaved(true)
            Logger.infoToast('Character created')
            setTimeout(() => router.replace('/characters/edit'), 0)
        } finally {
            setSaving(false)
        }
    }

    if (mode !== 'new' && !Number.isFinite(sourceCharacterId)) return <Redirect href=".." />

    return (
        <SafeAreaView edges={['bottom']} style={styles.container}>
            <HeaderTitle
                title={
                    mode === 'fork'
                        ? 'AI Fork Character'
                        : mode === 'edit'
                          ? 'AI Edit Character'
                          : 'Generate Character'
                }
            />
            <KeyboardAwareScrollView
                style={{ flex: 1 }}
                contentContainerStyle={styles.content}
                keyboardShouldPersistTaps="handled">
                <View>
                    <Text style={styles.title}>
                        {mode === 'fork'
                            ? sourceName
                                ? `Forking ${sourceName}`
                                : 'Loading Source Character'
                            : mode === 'edit'
                              ? sourceName
                                  ? `Editing ${sourceName}`
                                  : 'Loading Source Character'
                              : 'New Character Draft'}
                    </Text>
                    <Text style={styles.helperText}>
                        {mode === 'fork'
                            ? draft
                                ? 'Refine the generated fork, then review it before saving.'
                                : 'Describe what should change. The original card will stay untouched.'
                            : mode === 'edit'
                              ? 'Apply AI changes directly to this character, then review before saving.'
                              : 'Describe the character, setting, role, vibe, and opening scene.'}
                    </Text>
                </View>

                <QuickModelSelector />

                <ThemedTextInput
                    label={
                        mode === 'fork'
                            ? draft
                                ? 'Ask AI To Change'
                                : 'Fork Direction'
                            : mode === 'edit'
                              ? 'Edit Direction'
                              : 'Character Request'
                    }
                    value={request}
                    onChangeText={(value) => {
                        setRequest(value)
                        setRetryTask((current) =>
                            current?.target === 'primary' ? undefined : current
                        )
                    }}
                    placeholder={
                        mode === 'fork'
                            ? draft
                                ? 'Make the greeting longer, rewrite personality colder...'
                                : 'Make a modern AU, change the greeting, soften the personality...'
                            : mode === 'edit'
                              ? 'Make the greeting longer, rewrite personality colder...'
                              : 'A tired space medic with a dry sense of humor...'
                    }
                    numberOfLines={6}
                    multiline
                    editable={!generating}
                />

                {mode === 'new' && (
                    <NewCharacterBrief
                        generating={generating}
                        referenceImage={referenceImage}
                        setReferenceImage={setReferenceImage}
                        sendReferenceImage={sendReferenceImage}
                        setSendReferenceImage={setSendReferenceImage}
                        pickReferenceImage={pickReferenceImage}
                        relationship={relationship}
                        setRelationship={setRelationship}
                        premise={premise}
                        setPremise={setPremise}
                        toneAndBoundaries={toneAndBoundaries}
                        setToneAndBoundaries={setToneAndBoundaries}
                        greetingCount={greetingCount}
                        setGreetingCount={setGreetingCount}
                        greetingStyle={greetingStyle}
                        setGreetingStyle={setGreetingStyle}
                    />
                )}

                <View style={[styles.generationActions, { columnGap: spacing.m }]}>
                    <ThemedButton
                        label={
                            generating
                                ? primaryUsesRevision
                                    ? 'Applying...'
                                    : 'Generating...'
                                : primaryUsesRevision
                                  ? mode === 'edit'
                                      ? 'Apply Direction'
                                      : 'Apply Change'
                                  : draft
                                    ? 'Regenerate Draft'
                                    : 'Generate'
                        }
                        iconName={primaryUsesRevision ? 'edit' : draft ? 'reload' : 'user-add'}
                        variant={
                            generating || (primaryUsesRevision && !request.trim())
                                ? 'disabled'
                                : 'primary'
                        }
                        onPress={handleGenerate}
                        buttonStyle={{ flex: 1 }}
                    />
                    {generating && activeTaskTarget === 'primary' && (
                        <ThemedButton
                            label="Stop"
                            iconName="stop"
                            variant="critical"
                            onPress={handleStop}
                        />
                    )}
                    {!generating && retryTask?.target === 'primary' && (
                        <ThemedButton
                            label="Retry"
                            iconName="reload"
                            variant="secondary"
                            onPress={() => handleRetry('primary')}
                        />
                    )}
                </View>

                {reviewDraft && (
                    <View style={styles.reviewHeader}>
                        <Text style={styles.sectionTitle}>Review Draft</Text>
                        <View style={[styles.historyButtons, { columnGap: spacing.s }]}>
                            <ThemedButton
                                label="Undo"
                                iconName="undo"
                                variant={canUndo ? 'secondary' : 'disabled'}
                                onPress={handleUndo}
                            />
                            <ThemedButton
                                label="Redo"
                                iconName="redo"
                                variant={canRedo ? 'secondary' : 'disabled'}
                                onPress={handleRedo}
                            />
                        </View>
                    </View>
                )}

                {reviewDraft &&
                    textFields.map((field) => (
                        <ThemedTextInput
                            key={field.key}
                            label={field.label}
                            value={(reviewDraft[field.key] as string) ?? ''}
                            onFocus={() => {
                                editStartRef.current = draft
                            }}
                            onEndEditing={commitManualEdit}
                            onChangeText={(text) => setDraftField(field.key, text)}
                            numberOfLines={field.lines}
                            multiline={field.lines > 1}
                            editable={!generating}
                            style={field.lines > 1 ? { minHeight: field.lines * 38 } : undefined}
                        />
                    ))}

                {reviewDraft && (
                    <ThemedTextInput
                        label="Tags"
                        value={reviewDraft.tags.join(', ')}
                        onFocus={() => {
                            editStartRef.current = draft
                        }}
                        onEndEditing={commitManualEdit}
                        onChangeText={(text) => setDraftField('tags', text)}
                        placeholder="tag, another tag"
                        editable={!generating}
                    />
                )}

                {reviewDraft && visibleAlternateGreetings.length > 0 && (
                    <View style={styles.revisionBox}>
                        <View style={styles.reviewHeader}>
                            <Text style={styles.sectionTitle}>
                                Alternate Greeting {activeAlternateIndex + 1} /{' '}
                                {visibleAlternateGreetings.length}
                            </Text>
                            <View style={[styles.historyButtons, { columnGap: spacing.s }]}>
                                <ThemedButton
                                    label="Previous"
                                    iconName="left"
                                    variant={
                                        !generating && activeAlternateIndex > 0
                                            ? 'secondary'
                                            : 'disabled'
                                    }
                                    onPress={() =>
                                        setActiveAlternateIndex((current) =>
                                            Math.max(current - 1, 0)
                                        )
                                    }
                                />
                                <ThemedButton
                                    label="Next"
                                    iconName="right"
                                    variant={
                                        !generating &&
                                        activeAlternateIndex < visibleAlternateGreetings.length - 1
                                            ? 'secondary'
                                            : 'disabled'
                                    }
                                    onPress={() =>
                                        setActiveAlternateIndex((current) =>
                                            Math.min(
                                                current + 1,
                                                visibleAlternateGreetings.length - 1
                                            )
                                        )
                                    }
                                />
                            </View>
                        </View>
                        {taskStage?.kind === 'alternate' && (
                            <Text style={styles.helperText}>
                                Generating this greeting in its own request. The view will advance
                                automatically.
                            </Text>
                        )}
                        <ThemedTextInput
                            value={activeAlternateGreeting}
                            onChangeText={setAlternateGreeting}
                            numberOfLines={12}
                            multiline
                            editable={!generating}
                            style={{ minHeight: 12 * 38 }}
                        />
                    </View>
                )}

                {draft && mode !== 'fork' && (
                    <View style={styles.revisionBox}>
                        <ThemedTextInput
                            label="Ask AI To Change"
                            value={revision}
                            onChangeText={(value) => {
                                setRevision(value)
                                setRetryTask((current) =>
                                    current?.target === 'revision' ? undefined : current
                                )
                            }}
                            placeholder="Make the greeting longer, rewrite personality colder..."
                            numberOfLines={5}
                            multiline
                            editable={!generating}
                        />
                        <View style={[styles.generationActions, { columnGap: spacing.m }]}>
                            <ThemedButton
                                label={generating ? 'Applying...' : 'Apply Change'}
                                iconName="edit"
                                variant={generating || !revision.trim() ? 'disabled' : 'secondary'}
                                onPress={handleApplyRevision}
                                buttonStyle={{ flex: 1 }}
                            />
                            {generating && activeTaskTarget === 'revision' && (
                                <ThemedButton
                                    label="Stop"
                                    iconName="stop"
                                    variant="critical"
                                    onPress={handleStop}
                                />
                            )}
                            {!generating && retryTask?.target === 'revision' && (
                                <ThemedButton
                                    label="Retry"
                                    iconName="reload"
                                    variant="secondary"
                                    onPress={() => handleRetry('revision')}
                                />
                            )}
                        </View>
                    </View>
                )}

                {(generating || !!rawOutput) && (
                    <View style={styles.revisionBox}>
                        <Text style={styles.helperText}>
                            {generating
                                ? `${stageLabel}. This is the unprocessed model stream.`
                                : `${stageLabel}. This is the latest unprocessed model response.`}
                        </Text>
                        <ThemedTextInput
                            label={`Raw Model Output: ${stageLabel}`}
                            value={rawOutput}
                            onChangeText={setRawOutput}
                            placeholder="Waiting for the model to return text..."
                            numberOfLines={10}
                            multiline
                            editable={false}
                            style={{ minHeight: 240 }}
                        />
                    </View>
                )}
            </KeyboardAwareScrollView>

            <View style={[styles.footer, { columnGap: spacing.m }]}>
                <ThemedButton
                    label="Cancel"
                    iconName="close"
                    variant="secondary"
                    onPress={handleCancel}
                    buttonStyle={{ flex: 1 }}
                />
                <ThemedButton
                    label={
                        saving
                            ? 'Saving...'
                            : mode === 'edit'
                              ? 'Update Character'
                              : 'Save Character'
                    }
                    iconName="save"
                    variant={!draft || generating || saving ? 'disabled' : 'primary'}
                    onPress={handleSave}
                    buttonStyle={{ flex: 1 }}
                />
            </View>
        </SafeAreaView>
    )
}

export default CharacterDraftGeneratorScreen
