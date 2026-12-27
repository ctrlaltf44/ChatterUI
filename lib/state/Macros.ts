import { Macro, replaceMacroBase } from '@lib/utils/Macros'

import { Characters } from './Characters'

/**
 * @param text text to be filtered
 * @param options extraMacros definition
 * @returns
 */
export const replaceMacros = (
    text: string,
    options: { extraMacros: Macro[] } = { extraMacros: [] }
) => {
    let newtext: string = text
    const charName = Characters.useCharacterStore.getState().card?.name ?? ''
    const userName = Characters.useUserStore.getState().card?.name ?? ''
    const rules: Macro[] = [
        ...(options?.extraMacros ?? []),
        { macro: /{{?user}}?/g, value: userName },
        { macro: /{{?char}}?/g, value: charName },
    ]
    newtext = replaceMacroBase(text, { extraMacros: rules })
    return newtext
}
