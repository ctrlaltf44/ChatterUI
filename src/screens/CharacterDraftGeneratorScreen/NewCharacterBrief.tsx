import { View } from 'react-native'

import ThemedButton from '@components/buttons/ThemedButton'
import HorizontalSelector from '@components/input/HorizontalSelector'
import ThemedCheckbox from '@components/input/ThemedCheckbox'
import ThemedSlider from '@components/input/ThemedSlider'
import ThemedTextInput from '@components/input/ThemedTextInput'
import { CharacterReferenceImage } from '@lib/engine/CharacterTaskChat'
import { Theme } from '@lib/theme/ThemeManager'

import { GreetingStyle, greetingStyleDescription } from './draftUtils'
import { useStyles } from './styles'

type NewCharacterBriefProps = {
    generating: boolean
    referenceImage?: CharacterReferenceImage
    setReferenceImage: (image: CharacterReferenceImage | undefined) => void
    sendReferenceImage: boolean
    setSendReferenceImage: (value: boolean) => void
    pickReferenceImage: () => void
    relationship: string
    setRelationship: (value: string) => void
    premise: string
    setPremise: (value: string) => void
    toneAndBoundaries: string
    setToneAndBoundaries: (value: string) => void
    greetingCount: number
    setGreetingCount: (value: number) => void
    greetingStyle: GreetingStyle
    setGreetingStyle: (value: GreetingStyle) => void
}

const NewCharacterBrief = ({
    generating,
    referenceImage,
    setReferenceImage,
    sendReferenceImage,
    setSendReferenceImage,
    pickReferenceImage,
    relationship,
    setRelationship,
    premise,
    setPremise,
    toneAndBoundaries,
    setToneAndBoundaries,
    greetingCount,
    setGreetingCount,
    greetingStyle,
    setGreetingStyle,
}: NewCharacterBriefProps) => {
    const styles = useStyles()
    const { spacing } = Theme.useTheme()
    return (
        <View style={styles.revisionBox}>
            <View style={[styles.imageActions, { columnGap: spacing.m }]}>
                <ThemedButton
                    label={referenceImage ? 'Change Image' : 'Choose Image'}
                    iconName="picture"
                    variant={generating ? 'disabled' : 'secondary'}
                    onPress={pickReferenceImage}
                    buttonStyle={styles.imageButton}
                    labelStyle={styles.imageButtonLabel}
                />
                <ThemedCheckbox
                    compact
                    label="AI sees image"
                    value={sendReferenceImage}
                    onChangeValue={(value) => {
                        if (!generating) setSendReferenceImage(value)
                    }}
                />
                {referenceImage && (
                    <ThemedButton
                        iconName="delete"
                        variant={generating ? 'disabled' : 'critical'}
                        onPress={() => {
                            setReferenceImage(undefined)
                            setSendReferenceImage(false)
                        }}
                    />
                )}
            </View>
            <ThemedTextInput
                label="{{user}}'s Relationship to {{char}}"
                value={relationship}
                onChangeText={setRelationship}
                placeholder="Stranger, rival, partner, employee, Master..."
                editable={!generating}
            />
            <ThemedTextInput
                label="Opening Premise or Roleplay Focus"
                value={premise}
                onChangeText={setPremise}
                placeholder="Where the roleplay starts and what brings them together..."
                numberOfLines={4}
                multiline
                editable={!generating}
            />
            <ThemedTextInput
                label="Tone, Boundaries, and Must-Haves"
                value={toneAndBoundaries}
                onChangeText={setToneAndBoundaries}
                placeholder="Tone, rating, prohibited behavior, required traits..."
                numberOfLines={4}
                multiline
                editable={!generating}
            />
            <ThemedSlider
                label={`Total Greetings: ${greetingCount}`}
                value={greetingCount}
                onValueChange={setGreetingCount}
                min={1}
                max={20}
                step={1}
                precision={0}
                showInput={false}
                updateWhileSliding
                disabled={generating}
            />
            {greetingCount > 1 && (
                <HorizontalSelector
                    label="Greeting Style"
                    description={greetingStyleDescription[greetingStyle]}
                    selected={greetingStyle}
                    onPress={setGreetingStyle}
                    values={[
                        { label: 'Distinct', value: 'distinct' },
                        { label: 'Variations', value: 'variations' },
                        { label: 'Mix', value: 'mix' },
                    ]}
                />
            )}
        </View>
    )
}

export default NewCharacterBrief
