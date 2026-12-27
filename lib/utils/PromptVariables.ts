import { Characters } from '@lib/state/Characters'
import type { CharacterCardData } from '@lib/state/Characters'
import { Macro, replaceMacroBase } from '@lib/utils/Macros'

export type PromptVariableValues = {
    userPrompt?: string
    firstMessage?: string
    exampleGreetings?: string
    character?: CharacterCardData
    user?: CharacterCardData
}

export const promptVariableReference = [
    { name: '{{char}}', description: 'Character name' },
    { name: '{{user}}', description: 'Active persona name' },
    { name: '{{user_prompt}}', description: 'Direction or outline typed into an AI helper' },
    { name: '{{character_description}}', description: 'Character description field' },
    { name: '{{user_description}}', description: 'Active persona description field' },
    { name: '{{personality}}', description: 'Character personality field' },
    { name: '{{scenario}}', description: 'Character scenario field' },
    { name: '{{system_prompt}}', description: 'Character system prompt override field' },
    { name: '{{first_message}}', description: 'Main first message' },
    { name: '{{example_greetings}}', description: 'Existing alternate greetings/examples' },
    { name: '{{post_history_instructions}}', description: 'Post-history instructions field' },
    { name: '{{creator_notes}}', description: 'Creator notes field' },
]

const macro = (name: string, value?: string): Macro => ({
    // Match only the documented double-brace form. The previous optional
    // braces could unexpectedly alter ordinary text such as "{user}".
    macro: new RegExp(`\\{\\{${name}\\}\\}`, 'g'),
    value: value ?? '',
})

export const getPromptVariableMacros = (values: PromptVariableValues = {}) => {
    const character = values.character ?? Characters.useCharacterStore.getState().card
    const user = values.user ?? Characters.useUserStore.getState().card

    return [
        macro('char', character?.name),
        macro('user', user?.name),
        macro('user_prompt', values.userPrompt),
        macro('character_description', character?.description),
        macro('user_description', user?.description),
        macro('personality', character?.personality),
        macro('scenario', character?.scenario),
        macro('system_prompt', character?.system_prompt),
        macro('first_message', values.firstMessage ?? character?.first_mes),
        macro('example_greetings', values.exampleGreetings),
        macro('post_history_instructions', character?.post_history_instructions),
        macro('creator_notes', character?.creator_notes),
    ]
}

export const replacePromptVariables = (text: string, values: PromptVariableValues = {}) => {
    return replaceMacroBase(text, { extraMacros: getPromptVariableMacros(values) })
}
