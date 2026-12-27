import { eq } from 'drizzle-orm'
import { create } from 'zustand'
import { persist } from 'zustand/middleware'

import { db as database, readDb } from '@db'
import { Tokenizer } from '@lib/engine/Tokenizer'
import { Storage } from '@lib/enums/Storage'
import { instructs } from 'db/schema'

import { Characters } from './Characters'
import { Logger } from './Logger'
import { replaceMacros } from '../state/Macros'
import { createMMKVStorage } from '../storage/MMKV'
import { PromptVariableValues, replacePromptVariables } from '../utils/PromptVariables'
import { selectDefaultOrderProfile, SillyTavernOpenAIPreset } from '../utils/SillyTavernPreset'

export const defaultSystemPromptFormat =
    '{{system_prefix}}{{system_prompt}}\n{{character_desc}}\n{{personality}}\n{{scenario}}\n{{user_desc}}{{system_suffix}}'
export const defaultImpersonationPrompt =
    "Write {{user}}'s next reply in a chat between {{char}} and {{user}}. Do not write for {{char}}. Use this outline if provided: {{user_prompt}}"
const legacyGreetingGenerationPrompt = `Write a new alternate starting message for {{char}} in a chat with {{user}}.

Use the character definition and existing greetings to match {{char}}'s voice and opening style. Do not copy existing greetings. Do not write as {{user}}. Only output the greeting message.

User direction:
{{user_prompt}}`
const previousGreetingGenerationPrompt = `Write a new alternate starting message for {{char}} in a chat with {{user}}.

Use the character definition and existing greetings to match {{char}}'s voice and opening style.

The user direction is mandatory scene direction. Follow every concrete event, action, mood, relationship detail, and constraint it gives unless it directly conflicts with the character card. Show the requested situation happening in the greeting instead of merely mentioning or summarizing it.

Do not copy existing greetings. Do not write as {{user}}. Do not include speaker labels, analysis, markdown, or commentary. Only output the greeting message.

User direction:
{{user_prompt}}`
const verboseGreetingGenerationPrompt = `Write a new opening message for {{char}} in a roleplay with {{user}}.

Build a functional scene starter. Establish the location, immediate situation, relevant relationship context, and {{char}}'s characteristic behavior. Create forward pressure and several natural ways for {{user}} to respond, but do not resolve the scene's central tension.

Match {{char}}'s concrete voice, cadence, vocabulary, habits, and emotional reactions. Follow every requested event, mood, relationship detail, and constraint as an active part of the scene rather than merely mentioning it. Keep this greeting meaningfully different from existing greetings when a distinct scenario is requested.

Use {{char}} for the primary character and {{user}} for the user. Never write {{user}}'s dialogue, thoughts, feelings, decisions, consent, or actions. Use *action and narration* plus "spoken dialogue" consistently. Do not include speaker labels, analysis, fences, or commentary. Output only the greeting text.

Required direction:
{{user_prompt}}`
export const defaultGreetingGenerationPrompt = `Write a new opening message for {{char}} in a roleplay with {{user}}.

Write like a real scene, not a performance of "good writing." Use natural, grounded language, concrete actions, and details that matter. Avoid purple prose, overwriting, melodrama, thesaurus language, adjective or adverb piles, repetitive emphasis, stock romance narration, body-part inventories, and making the surroundings react just to intensify a moment. Do not restate one action or feeling in several ornate ways. Preserve {{char}}'s recognizable voice and behavior without copying verbosity or weak prose habits from existing greetings.

Start where interaction becomes possible. Give enough context to understand the immediate situation and why {{user}} can respond, include a clear conversational or situational hook, then stop before resolving it. Do not front-load backstory or turn the greeting into a complete chapter. Let the requested tone determine the necessary detail and length.

Follow every requested event, mood, relationship detail, and constraint as an active part of the scene rather than merely mentioning it. Keep the greeting meaningfully different from existing greetings when a distinct scenario is requested.

Use {{char}} for the primary character and {{user}} for the user. Never write {{user}}'s dialogue, thoughts, feelings, decisions, consent, or actions. Use *action and narration* plus "spoken dialogue" consistently. Do not include speaker labels, analysis, fences, or commentary. Output only the greeting text.

Required direction:
{{user_prompt}}`
const legacyCharacterGenerationPrompt = `Create a new roleplay character card from the user's request.

Return only valid JSON with this exact shape:
{
  "name": "Character name",
  "description": "Physical description and core identity",
  "personality": "Personality, behavior, motivations, and speech style",
  "scenario": "Roleplay setup and relationship to {{user}}",
  "first_mes": "The character's first greeting message",
  "mes_example": "Optional example dialogue",
  "creator_notes": "Optional notes for the user",
  "system_prompt": "Optional character-specific system prompt override",
  "post_history_instructions": "Optional post-history instructions",
  "tags": ["optional", "tags"]
}

Do not include markdown fences or commentary.

User request:
{{user_prompt}}`
const legacyCharacterRevisionPrompt = `Revise the current character draft using the user's instruction.

Return only valid JSON with this exact shape:
{
  "updates": {
    "field_name": "replacement value"
  }
}

Only include fields that need to change. Valid text fields are name, description, personality, scenario, first_mes, mes_example, creator_notes, system_prompt, and post_history_instructions. Treat system_prompt as the character-specific system prompt override text. The tags field must be an array of strings. Do not include markdown fences or commentary.

User instruction:
{{user_prompt}}`
const legacyDirectCharacterGenerationPrompt = `Can you write me a character card for this? Put it in JSON with these fields:
name, description, personality, scenario, first_mes, mes_example, creator_notes, system_prompt, post_history_instructions, and tags.

Use strings for every field except tags, which must be an array of strings. Return only the JSON object.

{{user_prompt}}`
const legacyDirectCharacterRevisionPrompt = `Can you edit this character card? Return only JSON in this form:
{"updates":{"field_name":"replacement value"}}

Only include fields you changed. Valid fields are name, description, personality, scenario, first_mes, mes_example, creator_notes, system_prompt, post_history_instructions, and tags. Tags must be an array of strings.

Changes:
{{user_prompt}}`
const legacySimpleCharacterGenerationPrompt = `{{user_prompt}}

put the full card in json with these fields so the app can read it:
name, description, personality, scenario, first_mes, mes_example, creator_notes, system_prompt, post_history_instructions, and tags.
use strings for everything except tags, which should be an array of strings. just send the json object.`
const legacySimpleCharacterRevisionPrompt = `{{user_prompt}}

put only the fields u changed in json like this:
{"updates":{"field_name":"replacement value"}}
valid fields are name, description, personality, scenario, first_mes, mes_example, creator_notes, system_prompt, post_history_instructions, and tags. tags should be an array of strings. just send the json object.`
const previousCharacterGenerationPrompt = `{{user_prompt}}

[respond only with the full character card v2 json. no explainin needed!]`
const previousCharacterRevisionPrompt = `{{user_prompt}}

[respond only with the fixed json. no explainin needed!]`

const verboseCharacterCardQualityGuide = `Character-card quality requirements:
- Put the primary character's literal name only in the name field. Use {{char}} for that character everywhere else. Never embed the intended user's real or profile name; use {{user}}.
- Build a reusable behavioral engine, not a biography plus adjectives. Define motives, habits, reactions, decisions, scene-driving behavior, meaningful limitations, blind spots, weaknesses, and failure modes.
- Make voice concrete through cadence, vocabulary, formality, pet names, verbal habits, emotional reactions, and representative dialogue. Do not rely on vague labels without evidence.
- Make {{char}} proactive without deciding {{user}}'s dialogue, thoughts, feelings, consent, decisions, or actions.
- Put stable identity and always-relevant behavior in description/personality, and the opening relationship and situation in scenario. Use mes_example to demonstrate voice and reactions with <START> blocks, not as a second biography.
- Use *action and narration* plus "spoken dialogue" consistently in greetings and examples.
- Make first_mes a functional scene starter with location, immediate situation, relationship context, characteristic behavior, forward pressure, and several natural openings for {{user}}. Do not resolve its central tension.
- Avoid generic filler, repeated appearance narration, adjective piles, needless supporting-character detail, and duplicated prose across fields.
- Leave system_prompt and post_history_instructions blank unless they provide a concrete behavioral benefit. Never add jailbreak residue, fake ethical exceptions, or instructions to ignore prior prompts.
- Do not confidently invent uncertain canon facts. Use supplied facts and preserve internal consistency.
- Before answering, silently verify request fidelity, voice, macro use, user agency, field economy, greeting interactivity, and valid JSON.`
const verboseCharacterGenerationPrompt = `Create a complete Character Card V2 from the user's brief.

${verboseCharacterCardQualityGuide}

Return only valid JSON with this exact shape:
{"spec":"chara_card_v2","spec_version":"2.0","data":{"name":"","description":"","personality":"","scenario":"","first_mes":"","mes_example":"","creator_notes":"","system_prompt":"","post_history_instructions":"","tags":[]}}

User brief:
{{user_prompt}}`
const verboseCharacterRevisionPrompt = `Revise the attached character card according to the user's instruction.

${verboseCharacterCardQualityGuide}

Preserve strong existing material that the instruction does not target. Do not erase unrelated fields. Apply requested identity, relationship, setting, or voice changes consistently across every affected field and remove contradictions introduced by the change. Preserve alternate greeting premises unless the instruction requires changing them.

Return only valid JSON in this shape:
{"updates":{"field_name":"replacement value"}}
Only include fields that genuinely need changes. Valid fields are name, description, personality, scenario, first_mes, mes_example, creator_notes, system_prompt, post_history_instructions, and tags. Tags must be an array of strings.

Revision instruction:
{{user_prompt}}`

const characterCardQualityGuide = `Character-card quality requirements:
- Put the primary character's literal name only in the name field. Use {{char}} for that character everywhere else. Never embed the intended user's real or profile name; use {{user}}.
- Build a reusable behavioral engine, not a biography plus adjectives. Include only motives, habits, reactions, limitations, and failure modes that materially affect roleplay. Do not fill categories merely to sound comprehensive.
- Make voice concrete through a few useful speech patterns and representative lines. Do not bury it under exhaustive trait lists or vague labels.
- Make {{char}} proactive without deciding {{user}}'s dialogue, thoughts, feelings, consent, decisions, or actions.
- Put stable identity and always-relevant behavior in description/personality, and the opening relationship and situation in scenario. Use mes_example to demonstrate voice and reactions with compact <START> exchanges, not as a second biography.
- Write naturally and concretely. Avoid purple prose, overwriting, melodrama, thesaurus language, adjective or adverb piles, repetitive emphasis, stock romance narration, exhaustive body description, and ornamental details that do not affect character or play. Preserve facts and characterization, not weak wording.
- Use *action and narration* plus "spoken dialogue" consistently in greetings and examples.
- Make first_mes a grounded, playable scene starter. Begin where interaction becomes possible, provide only the context needed to understand the moment, give {{user}} a clear hook, and stop before resolving it. Do not front-load backstory or write a complete chapter. Let the requested tone determine the necessary detail and length.
- Keep fields economical: avoid generic filler, repeated appearance narration, needless supporting-character detail, and duplicated information across fields.
- Leave system_prompt and post_history_instructions blank unless they provide a concrete behavioral benefit. Never add jailbreak residue, fake ethical exceptions, or instructions to ignore prior prompts.
- Do not confidently invent uncertain canon facts. Use supplied facts and preserve internal consistency.
- Before answering, silently verify request fidelity, natural prose, voice, macro use, user agency, field economy, greeting interactivity, and valid JSON.`

export const defaultCharacterGenerationPrompt = `Create a complete Character Card V2 from the user's brief.

${characterCardQualityGuide}

Return only valid JSON with this exact shape:
{"spec":"chara_card_v2","spec_version":"2.0","data":{"name":"","description":"","personality":"","scenario":"","first_mes":"","mes_example":"","creator_notes":"","system_prompt":"","post_history_instructions":"","tags":[]}}

User brief:
{{user_prompt}}`
export const previousUpdatesOnlyCharacterRevisionPrompt = `Revise the attached character card according to the user's instruction.

${characterCardQualityGuide}

Preserve strong existing material that the instruction does not target. Preserve the underlying facts and characterization, not verbose, repetitive, melodramatic, or ornamental wording. Do not erase unrelated fields. Apply requested identity, relationship, setting, or voice changes consistently across every affected field and remove contradictions introduced by the change. Preserve alternate greeting premises unless the instruction requires changing them.

Return only valid JSON in this shape:
{"updates":{"field_name":"replacement value"}}
Only include fields that genuinely need changes. Valid fields are name, description, personality, scenario, first_mes, mes_example, creator_notes, system_prompt, post_history_instructions, and tags. Tags must be an array of strings.

Revision instruction:
{{user_prompt}}`

export const previousEditToolCharacterRevisionPrompt = `Revise the attached character card according to the user's instruction.

${characterCardQualityGuide}

Preserve strong existing material that the instruction does not target. Preserve the underlying facts and characterization, not verbose, repetitive, melodramatic, or ornamental wording. Do not erase unrelated fields. Apply requested identity, relationship, setting, or voice changes consistently across every affected field and remove contradictions introduced by the change. Preserve alternate greeting premises unless the instruction requires changing them.

You have two tools. Prefer the smallest tool that does the job.

1. Targeted edits (preferred for small or localized changes):
{"edits":[{"field":"description","find":"exact text currently in the card","replace":"new text","all":false}]}
- "find" must be copied exactly from the current card text, long enough to be unique within that field.
- "replace" is the full replacement for the found text. Use "" to delete it.
- Set "all" to true only when every occurrence in the field should change.
- Use several small edits rather than one giant edit.

2. Full field rewrites (only when a field genuinely needs restructuring):
{"updates":{"field_name":"complete replacement value"}}

Combine them when needed:
{"updates":{...},"edits":[...]}

Also set "regenerate_greetings" (boolean, top level). Use false when the change does not affect the alternate greetings (typo fixes, tag changes, notes, small wording tweaks). Use true when identity, setting, relationship, tone, or scenario changes should flow into the greetings:
{"updates":{...},"edits":[...],"regenerate_greetings":false}

Do not rewrite a whole field to change one sentence. Do not include fields or edits that are not required by the instruction. Valid fields are name, description, personality, scenario, first_mes, mes_example, creator_notes, system_prompt, post_history_instructions, and tags. Tags can only be changed through updates and must be an array of strings.

Return only valid JSON.

Revision instruction:
{{user_prompt}}`

export const previousDecisionProcedureCharacterRevisionPrompt = `You are editing the attached character card like a file. Never rewrite what you can patch.

${characterCardQualityGuide}

Preserve strong existing material that the instruction does not target. Preserve the underlying facts and characterization, not verbose, repetitive, melodramatic, or ornamental wording. Do not erase unrelated fields. Apply requested identity, relationship, setting, or voice changes consistently across every affected field and remove contradictions introduced by the change.

Decision procedure, in order:
1. Can find/replace edits express the change? Use "edits". This is the default tool.
2. Does a whole field genuinely need restructuring from scratch? Only then use "updates" for that field.
3. Do greetings need changes? Use "greeting_ops" to edit, rewrite, add, or remove specific greetings. index 0 is the first alternate greeting in alternate_greetings; the main first message is the first_mes field, not a greeting op.

Card field edits (the default tool):
{"edits":[{"field":"description","find":"exact text currently in the card","replace":"new text","all":false}]}
- "find" must be copied exactly from the current card text, long enough to be unique within that field.
- "replace" is the full replacement for the found text. Use "" to delete it.
- Set "all" to true only when every occurrence in the field should change.
- Use several small edits rather than one giant edit.

Full field rewrites (rare):
{"updates":{"field_name":"complete replacement value"}}
Never put a field in updates when its content is mostly unchanged; use edits instead. Never restate unchanged fields.

Greeting operations:
{"greeting_ops":[
{"action":"edit","index":0,"find":"exact text","replace":"new text"},
{"action":"rewrite","index":1,"text":"complete new greeting"},
{"action":"add","text":"a brand new greeting"},
{"action":"remove","index":2}
]}

Optional top-level flag "regenerate_greetings": set true only when a sweeping identity, setting, relationship, tone, or scenario change should force every greeting to be rebuilt by the app. When you used greeting_ops or greetings are unaffected, omit it or set false.

A typical small request needs only something like:
{"edits":[{"field":"description","find":"...","replace":"..."}]}

Valid fields are name, description, personality, scenario, first_mes, mes_example, creator_notes, system_prompt, post_history_instructions, and tags. Tags can only be changed through updates and must be an array of strings.

Return only valid JSON.

Revision instruction:
{{user_prompt}}`

export const previousHardRuleCharacterRevisionPrompt = `You are editing the attached character card like a file. Never rewrite what you can patch.

${characterCardQualityGuide}

Preserve strong existing material that the instruction does not target. Preserve the underlying facts and characterization, not verbose, repetitive, melodramatic, or ornamental wording. Do not erase unrelated fields. Apply requested identity, relationship, setting, or voice changes consistently across every affected field and remove contradictions introduced by the change.

Decision procedure, in order:
1. Can find/replace edits express the change? Use "edits". This is the default tool.
2. Does a whole field genuinely need restructuring from scratch? Only then use "updates" for that field.
3. Do greetings need changes? Use "greeting_ops" to edit, rewrite, add, or remove specific greetings. index 0 is the first alternate greeting in alternate_greetings; the main first message is the first_mes field, not a greeting op.

Card field edits (the default tool):
{"edits":[{"field":"description","find":"exact text currently in the card","replace":"new text","all":false}]}
- "find" must be copied exactly from the current card text, long enough to be unique within that field.
- "replace" is the full replacement for the found text. Use "" to delete it.
- Set "all" to true only when every occurrence in the field should change.
- Use several small edits rather than one giant edit.

Full field rewrites (rare):
{"updates":{"field_name":"complete replacement value"}}
Hard rule: the app compares every updates field against the current text. If most of the field is unchanged, the response is rejected and re-requested as edits. Sending a full field to change a few sentences will fail. When in doubt, use edits.

Greeting operations:
{"greeting_ops":[
{"action":"edit","index":0,"find":"exact text","replace":"new text"},
{"action":"rewrite","index":1,"text":"complete new greeting"},
{"action":"add","text":"a brand new greeting"},
{"action":"remove","index":2}
]}

Optional top-level flag "regenerate_greetings": set true only when a sweeping identity, setting, relationship, tone, or scenario change should force every greeting to be rebuilt by the app. When you used greeting_ops or greetings are unaffected, omit it or set false.

A typical small request needs only something like:
{"edits":[{"field":"description","find":"...","replace":"..."}]}

Valid fields are name, description, personality, scenario, first_mes, mes_example, creator_notes, system_prompt, post_history_instructions, and tags. Tags can only be changed through updates and must be an array of strings.

Return only valid JSON.

Revision instruction:
{{user_prompt}}`

export const defaultCharacterRevisionPrompt = `You are patching the attached character card like files in a coding workspace. Return operations, never a rewritten card.

${characterCardQualityGuide}

Preserve every character of existing material that the instruction does not target, including codes, URLs, punctuation, spacing, and formatting. Apply only the requested changes. Do not clean up, paraphrase, summarize, or restyle nearby text.

The only card-text tool available for this request is field-scoped find/replace:
{"edits":{"description":[{"find":"exact text copied from the current description","replace":"replacement text","all":false}]}}

Each key inside "edits" is a field. Its value is a list of independent find/replace operations, applied in order.
- Valid editable fields: name, description, personality, scenario, first_mes, mes_example, creator_notes, system_prompt, post_history_instructions.
- Copy every "find" value character-for-character from the attached current card.
- Keep each operation as small as practical, like changing lines in a file.
- "replace" contains only the replacement for that matched text. Use "" to delete it.
- Set "all" true only when every exact occurrence should change.
- Use several operations when separate parts need changes.
- There is no full-description or full-field update tool in normal patch mode. Never output "updates" or restate a complete field.

To replace tags, use the separate tag tool:
{"set_tags":["tag one","tag two"]}

For alternate greetings, use only the required greeting operations:
{"greeting_ops":[
{"action":"edit","index":0,"find":"exact text","replace":"new text","all":false},
{"action":"rewrite","index":1,"text":"complete new greeting"},
{"action":"add","text":"a brand new greeting"},
{"action":"remove","index":2}
]}
index 0 is the first item in alternate_greetings. The main first message is field first_mes and uses the normal edits tool.

Set "regenerate_greetings":true only when the user explicitly asks to rebuild every alternate greeting. Otherwise omit it.

Typical response:
{"edits":{"description":[{"find":"old line","replace":"new line"}]}}

Return one valid JSON object and nothing else.

Revision instruction:
{{user_prompt}}`

const addUserPromptMacro = (prompt?: string) => {
    const basePrompt = prompt?.trim() || defaultImpersonationPrompt
    if (basePrompt.includes('user_prompt')) return basePrompt
    return `${basePrompt} Use this outline if provided: {{user_prompt}}`
}

const defaultGenerics = {
    wrap: false,
    macro: false,
    names: false,
    names_force_groups: false,
    timestamp: false,
    examples: true,
    format_type: 0,
    scenario: true,
    personality: true,
    hide_think_tags: true,
    use_common_stop: true,
    send_images: true,
    send_audio: true,
    send_documents: true,
    last_image_only: true,
    system_prompt_format: defaultSystemPromptFormat,
    impersonation_prompt: defaultImpersonationPrompt,
    greeting_generation_prompt: defaultGreetingGenerationPrompt,
    character_generation_prompt: defaultCharacterGenerationPrompt,
    character_revision_prompt: defaultCharacterRevisionPrompt,
    format_mode: 'legacy',
    sillytavern_settings_json: '{}',
    sillytavern_prompts_json: '[]',
    sillytavern_prompt_order_json: '[]',
    sillytavern_active_order_id: '',
    paired_sampler_name: '',
}

const addSillyTavernDefaults = (instruct: Partial<InstructType>) => {
    instruct.format_mode ??= 'legacy'
    instruct.sillytavern_settings_json ??= '{}'
    instruct.sillytavern_prompts_json ??= '[]'
    instruct.sillytavern_prompt_order_json ??= '[]'
    instruct.sillytavern_active_order_id ??= ''
    instruct.paired_sampler_name ??= ''
    return instruct
}

const defaultInstructs: InstructType[] = [
    {
        system_prompt: "Write {{char}}'s next reply in a chat between {{char}} and {{user}}.",
        system_prefix: '<|im_start|>system\n',
        system_suffix: '<|im_end|>\n',
        input_prefix: '<|im_start|>user\n',
        input_suffix: '<|im_end|>\n',
        output_prefix: '<|im_start|>assistant\n',
        last_output_prefix: '<|im_start|>assistant\n',
        output_suffix: '<|im_end|>\n',
        stop_sequence: '<|im_end|>',
        user_alignment_message: '',
        activation_regex: '',
        name: 'ChatML',
        ...defaultGenerics,
    },
    {
        system_prompt: "Write {{char}}'s next reply in a chat between {{char}} and {{user}}.",
        system_prefix: '### Instruction: ',
        system_suffix: '\n',
        input_prefix: '### Instruction: ',
        input_suffix: '\n',
        output_prefix: '### Response: ',
        last_output_prefix: '### Response: ',
        output_suffix: '\n',
        stop_sequence: '### Instruction',
        user_alignment_message: '',
        activation_regex: '',
        name: 'Alpaca',
        ...defaultGenerics,
    },
    {
        system_prompt: "Write {{char}}'s next reply in a chat between {{char}} and {{user}}.",
        system_prefix: '<|start_header_id|>system<|end_header_id|>\n\n',
        system_suffix: '<|eot_id|>',
        input_prefix: '<|start_header_id|>user<|end_header_id|>\n\n',
        input_suffix: '<|eot_id|>',
        output_prefix: '<|start_header_id|>assistant<|end_header_id|>\n\n',
        last_output_prefix: '<|start_header_id|>assistant<|end_header_id|>\n\n',
        output_suffix: '<|eot_id|>',
        stop_sequence: '<|eot_id|>',
        user_alignment_message: '',
        activation_regex: '',
        name: 'Llama 3',
        ...defaultGenerics,
    },
    {
        system_prompt: "Write {{char}}'s next reply in a chat between {{char}} and {{user}}.",
        system_prefix: '<|system|>\n',
        system_suffix: '<|endoftext|>\n',
        input_prefix: '<|user|>\n',
        input_suffix: '<|endoftext|>\n',
        output_prefix: '<|assistant|>\n',
        last_output_prefix: '<|assistant|>\n',
        output_suffix: '<|endoftext|>\n',
        stop_sequence: '<|endoftext|>',
        user_alignment_message: '',
        activation_regex: '',
        name: 'StableLM-Zephyr',
        ...defaultGenerics,
    },
    {
        system_prompt: "Write {{char}}'s next reply in a chat between {{char}} and {{user}}.",
        system_prefix: '<|system|>\n',
        system_suffix: '<|end|>\n',
        input_prefix: '<|user|>\n',
        input_suffix: '<|end|>\n',
        output_prefix: '<|assistant|>\n',
        last_output_prefix: '<|assistant|>\n',
        output_suffix: '<|end|>\n',
        stop_sequence: '<|end|>',
        user_alignment_message: '',
        activation_regex: '',
        name: 'phi3',
        ...defaultGenerics,
    },
    {
        system_prompt: "Write {{char}}'s next reply in a chat between {{char}} and {{user}}.",
        system_prefix: '<start_of_turn>user\n',
        system_suffix: '<end_of_turn>\n',
        input_prefix: '<start_of_turn>user\n',
        input_suffix: '<end_of_turn>\n',
        output_prefix: '<start_of_turn>model\n',
        last_output_prefix: '<start_of_turn>model\n',
        output_suffix: '<end_of_turn>\n',
        stop_sequence: '<end_of_turn>',
        user_alignment_message: '',
        activation_regex: '',
        name: 'Gemma 2',
        ...defaultGenerics,
    },
    {
        system_prompt: "Write {{char}}'s next reply in a chat between {{char}} and {{user}}.",
        system_prefix: '',
        system_suffix: '',
        input_prefix: '[INST]',
        input_suffix: '',
        output_prefix: '[/INST]',
        last_output_prefix: '[/INST]',
        output_suffix: '</s>',
        stop_sequence: '</s>',
        user_alignment_message: '',
        activation_regex: '',
        name: 'Mistral V1',
        ...defaultGenerics,
    },
    {
        system_prompt: "Write {{char}}'s next reply in a chat between {{char}} and {{user}}.",
        system_prefix: '',
        system_suffix: '',
        input_prefix: '<｜User｜>',
        input_suffix: '',
        output_prefix: '<｜Assistant｜>',
        last_output_prefix: '<｜Assistant｜>',
        output_suffix: '<｜end▁of▁sentence｜>',
        stop_sequence: '<｜end▁of▁sentence｜>',
        user_alignment_message: '',
        activation_regex: 'deepseek',
        name: 'DeepSeek-R1',
        ...defaultGenerics,
    },
]

export const outputPrefixes = defaultInstructs
    .map((item) => item.output_prefix)
    .filter((item) => !!item)

export const commonStopStrings = [
    '</s>',
    '<|end|>',
    '<|eot_id|>',
    '<|end_of_text|>',
    '<|im_end|>',
    '<|EOT|>',
    '<|END_OF_TURN_TOKEN|>',
    '<|end_of_turn|>',
    '<|endoftext|>',
    '<end_of_turn>',
    '<eos>',
    '<｜end▁of▁sentence｜>',
]

type InstructState = {
    data: InstructType | undefined
    load: (id: number) => Promise<void>
    setData: (instruct: InstructType) => void
    tokenCache: InstructTokenCache | undefined
    getCache: (charName: string, userName: string) => Promise<InstructTokenCache>
    replacedMacros: (values?: PromptVariableValues) => InstructType
    getStopSequence: () => string[]
}

export type InstructListItem = {
    id: number
    name: string
}

export type InstructTokenCache = {
    charName: string
    userName: string
    system_prompt_length: number
    system_prefix_length: number
    system_suffix_length: number
    input_prefix_length: number
    input_suffix_length: number
    output_prefix_length: number
    last_output_prefix_length: number
    output_suffix_length: number
    user_alignment_message_length: number
}

export namespace Instructs {
    export const defaultInstruct: InstructType = {
        system_prompt: "Write {{char}}'s next reply in a chat between {{char}} and {{user}}.",
        system_prefix: '### Instruction: ',
        system_suffix: '\n',
        input_prefix: '### Instruction: ',
        input_suffix: '\n',
        output_prefix: '### Response: ',
        last_output_prefix: '### Response: ',
        output_suffix: '\n',
        stop_sequence: '### Instruction',
        user_alignment_message: '',
        activation_regex: '',
        name: 'Default',
        ...defaultGenerics,
    }

    export const useInstruct = create<InstructState>()(
        persist(
            (set, get: () => InstructState) => ({
                data: defaultInstructs[0],
                tokenCache: undefined,
                load: async (id: number) => {
                    const data = await db.query.instruct(id)
                    set({ data: data, tokenCache: undefined })
                },
                setData: (instruct: InstructType) => {
                    set({ data: instruct, tokenCache: undefined })
                },
                getCache: async (charName: string, userName: string) => {
                    const cache = get().tokenCache
                    if (cache && cache.charName === charName && cache.userName === userName)
                        return cache
                    const instruct = get().replacedMacros()
                    if (!instruct)
                        return {
                            charName: charName,
                            userName: userName,
                            system_prompt_length: 0,
                            system_prefix_length: 0,
                            system_suffix_length: 0,
                            input_prefix_length: 0,
                            input_suffix_length: 0,
                            output_prefix_length: 0,
                            last_output_prefix_length: 0,
                            output_suffix_length: 0,
                            user_alignment_message_length: 0,
                        }
                    const getTokenCount = Tokenizer.getTokenizer()

                    const newCache: InstructTokenCache = {
                        charName: charName,
                        userName: userName,
                        system_prompt_length: await getTokenCount(instruct.system_prompt),
                        system_prefix_length: await getTokenCount(instruct.system_prefix),
                        system_suffix_length: await getTokenCount(instruct.system_suffix),
                        input_prefix_length: await getTokenCount(instruct.input_prefix),
                        input_suffix_length: await getTokenCount(instruct.input_suffix),
                        output_prefix_length: await getTokenCount(instruct.output_prefix),
                        last_output_prefix_length: await getTokenCount(instruct.last_output_prefix),
                        output_suffix_length: await getTokenCount(instruct.output_suffix),
                        user_alignment_message_length: await getTokenCount(instruct.system_prompt),
                    }
                    set({ tokenCache: newCache })
                    return newCache
                },
                replacedMacros: (values) => {
                    const baseInstruct = get().data

                    if (!baseInstruct) {
                        Logger.errorToast('Something wrong happened with Instruct data')
                        return Instructs.defaultInstruct
                    }

                    const instruct: InstructType = {
                        ...baseInstruct,
                        system_prompt: replacePromptVariables(baseInstruct.system_prompt, values),
                        system_prefix: replacePromptVariables(baseInstruct.system_prefix, values),
                        system_suffix: replacePromptVariables(baseInstruct.system_suffix, values),
                        input_prefix: replacePromptVariables(baseInstruct.input_prefix, values),
                        input_suffix: replacePromptVariables(baseInstruct.input_suffix, values),
                        output_prefix: replacePromptVariables(baseInstruct.output_prefix, values),
                        last_output_prefix: replacePromptVariables(
                            baseInstruct.last_output_prefix,
                            values
                        ),
                        output_suffix: replacePromptVariables(baseInstruct.output_suffix, values),
                        user_alignment_message: replacePromptVariables(
                            baseInstruct.system_prompt,
                            values
                        ),
                        impersonation_prompt: replaceMacros(
                            addUserPromptMacro(baseInstruct.impersonation_prompt)
                        ),
                        greeting_generation_prompt: baseInstruct.greeting_generation_prompt,
                        character_generation_prompt: baseInstruct.character_generation_prompt,
                        character_revision_prompt: baseInstruct.character_revision_prompt,
                        stop_sequence: replacePromptVariables(baseInstruct.stop_sequence, values),
                    }

                    return instruct
                },
                getStopSequence: () => {
                    const instruct = get().replacedMacros()
                    const sequence: string[] = []
                    let extras: string[] = []
                    if (instruct.names) {
                        const userName = Characters.useUserStore.getState().card?.name
                        const charName = Characters.useCharacterStore.getState()?.card?.name
                        if (userName) sequence.push(`${userName} :`)
                        if (charName) sequence.push(`${charName} :`)
                    }

                    if (instruct.stop_sequence !== '')
                        instruct.stop_sequence
                            .split(',')
                            .forEach((item) => item !== '' && sequence.push(item))

                    if (instruct.use_common_stop) {
                        extras = [...extras, ...commonStopStrings]
                    }

                    return [...sequence, ...extras]
                },
            }),
            {
                name: Storage.Instruct,
                storage: createMMKVStorage(),
                // This migration reads the SQL store. app/index.tsx starts hydration only
                // after Drizzle has successfully applied every schema migration.
                skipHydration: true,
                partialize: (state) => ({ data: state.data }),
                version: 23,
                migrate: async (persistedState: any, version) => {
                    if (!version) {
                        persistedState.data.timestamp = false
                        persistedState.data.examples = true
                        persistedState.data.format_type = 0
                        Logger.info('[INSTRUCT] Migrated to v1')
                    }
                    if (version === 1) {
                        persistedState.data.last_output_prefix = persistedState.data.output_prefix
                        const entries = await database.query.instructs.findMany({
                            columns: {
                                id: true,
                                output_prefix: true,
                            },
                        })
                        entries.forEach(async (item) => {
                            await database
                                .update(instructs)
                                .set({ last_output_prefix: item.output_prefix })
                                .where(eq(instructs.id, item.id))
                        })

                        Logger.info('[INSTRUCT] Migrated to v2')
                    }
                    if (version === 2) {
                        persistedState.data.scenario = true
                        persistedState.data.personality = true
                    }

                    if (version === 3) {
                        persistedState.data.hide_think_tags = true
                    }

                    if (version === 4) {
                        persistedState.data.use_common_stop = true
                    }

                    if (version === 5) {
                        persistedState.data.send_images = true
                        persistedState.data.send_audio = true
                        persistedState.data.send_documents = true
                        persistedState.data.last_image_only = true
                    }

                    if (version === 6) {
                        persistedState.data.system_prompt_format = defaultSystemPromptFormat
                    }

                    if (version === 7) {
                        persistedState.data.impersonation_prompt = defaultImpersonationPrompt
                    }

                    if (version <= 8) {
                        persistedState.data.impersonation_prompt = addUserPromptMacro(
                            persistedState.data.impersonation_prompt
                        )
                    }

                    if (version <= 9) {
                        persistedState.data.greeting_generation_prompt =
                            defaultGreetingGenerationPrompt
                    }

                    if (
                        version <= 11 &&
                        (!persistedState.data.greeting_generation_prompt ||
                            persistedState.data.greeting_generation_prompt ===
                                legacyGreetingGenerationPrompt)
                    ) {
                        persistedState.data.greeting_generation_prompt =
                            defaultGreetingGenerationPrompt
                    }

                    if (version <= 10) {
                        persistedState.data.character_generation_prompt =
                            defaultCharacterGenerationPrompt
                        persistedState.data.character_revision_prompt =
                            defaultCharacterRevisionPrompt
                    }

                    if (version <= 12) {
                        addSillyTavernDefaults(persistedState.data)
                    }

                    if (version <= 14) {
                        if (
                            !persistedState.data.character_generation_prompt ||
                            [
                                legacyCharacterGenerationPrompt,
                                legacyDirectCharacterGenerationPrompt,
                            ].includes(persistedState.data.character_generation_prompt)
                        ) {
                            persistedState.data.character_generation_prompt =
                                defaultCharacterGenerationPrompt
                        }
                        if (
                            !persistedState.data.character_revision_prompt ||
                            [
                                legacyCharacterRevisionPrompt,
                                legacyDirectCharacterRevisionPrompt,
                            ].includes(persistedState.data.character_revision_prompt)
                        ) {
                            persistedState.data.character_revision_prompt =
                                defaultCharacterRevisionPrompt
                        }

                        const entries = await database.query.instructs.findMany({
                            columns: {
                                id: true,
                                character_generation_prompt: true,
                                character_revision_prompt: true,
                            },
                        })
                        await Promise.all(
                            entries.map(async (item) => {
                                const updates = {
                                    ...([
                                        legacyCharacterGenerationPrompt,
                                        legacyDirectCharacterGenerationPrompt,
                                    ].includes(item.character_generation_prompt)
                                        ? {
                                              character_generation_prompt:
                                                  defaultCharacterGenerationPrompt,
                                          }
                                        : {}),
                                    ...([
                                        legacyCharacterRevisionPrompt,
                                        legacyDirectCharacterRevisionPrompt,
                                    ].includes(item.character_revision_prompt)
                                        ? {
                                              character_revision_prompt:
                                                  defaultCharacterRevisionPrompt,
                                          }
                                        : {}),
                                }
                                if (Object.keys(updates).length === 0) return
                                await database
                                    .update(instructs)
                                    .set(updates)
                                    .where(eq(instructs.id, item.id))
                            })
                        )
                    }

                    if (version <= 15) {
                        if (
                            !persistedState.data.character_generation_prompt ||
                            persistedState.data.character_generation_prompt ===
                                legacySimpleCharacterGenerationPrompt
                        ) {
                            persistedState.data.character_generation_prompt =
                                defaultCharacterGenerationPrompt
                        }
                        if (
                            !persistedState.data.character_revision_prompt ||
                            persistedState.data.character_revision_prompt ===
                                legacySimpleCharacterRevisionPrompt
                        ) {
                            persistedState.data.character_revision_prompt =
                                defaultCharacterRevisionPrompt
                        }

                        const entries = await database.query.instructs.findMany({
                            columns: {
                                id: true,
                                character_generation_prompt: true,
                                character_revision_prompt: true,
                            },
                        })
                        await Promise.all(
                            entries.map(async (item) => {
                                const updates = {
                                    ...(item.character_generation_prompt ===
                                    legacySimpleCharacterGenerationPrompt
                                        ? {
                                              character_generation_prompt:
                                                  defaultCharacterGenerationPrompt,
                                          }
                                        : {}),
                                    ...(item.character_revision_prompt ===
                                    legacySimpleCharacterRevisionPrompt
                                        ? {
                                              character_revision_prompt:
                                                  defaultCharacterRevisionPrompt,
                                          }
                                        : {}),
                                }
                                if (Object.keys(updates).length === 0) return
                                await database
                                    .update(instructs)
                                    .set(updates)
                                    .where(eq(instructs.id, item.id))
                            })
                        )
                    }

                    if (version <= 16) {
                        const usesLegacySillyTavernStops = (instruct: {
                            format_mode?: string
                            stop_sequence?: string
                            use_common_stop?: boolean
                        }) =>
                            instruct.format_mode === 'sillytavern_openai' &&
                            instruct.stop_sequence === defaultInstruct.stop_sequence &&
                            instruct.use_common_stop === true

                        if (usesLegacySillyTavernStops(persistedState.data)) {
                            persistedState.data.stop_sequence = ''
                            persistedState.data.use_common_stop = false
                        }

                        const entries = await database.query.instructs.findMany({
                            columns: {
                                id: true,
                                format_mode: true,
                                stop_sequence: true,
                                use_common_stop: true,
                            },
                        })
                        await Promise.all(
                            entries.filter(usesLegacySillyTavernStops).map(async (item) => {
                                await database
                                    .update(instructs)
                                    .set({
                                        stop_sequence: '',
                                        use_common_stop: false,
                                    })
                                    .where(eq(instructs.id, item.id))
                            })
                        )
                    }

                    if (version <= 17) {
                        if (
                            persistedState.data.greeting_generation_prompt ===
                            previousGreetingGenerationPrompt
                        )
                            persistedState.data.greeting_generation_prompt =
                                defaultGreetingGenerationPrompt
                        if (
                            persistedState.data.character_generation_prompt ===
                            previousCharacterGenerationPrompt
                        )
                            persistedState.data.character_generation_prompt =
                                defaultCharacterGenerationPrompt
                        if (
                            persistedState.data.character_revision_prompt ===
                            previousCharacterRevisionPrompt
                        )
                            persistedState.data.character_revision_prompt =
                                defaultCharacterRevisionPrompt

                        const entries = await database.query.instructs.findMany({
                            columns: {
                                id: true,
                                greeting_generation_prompt: true,
                                character_generation_prompt: true,
                                character_revision_prompt: true,
                            },
                        })
                        await Promise.all(
                            entries.map(async (item) => {
                                const updates = {
                                    ...(item.greeting_generation_prompt ===
                                    previousGreetingGenerationPrompt
                                        ? {
                                              greeting_generation_prompt:
                                                  defaultGreetingGenerationPrompt,
                                          }
                                        : {}),
                                    ...(item.character_generation_prompt ===
                                    previousCharacterGenerationPrompt
                                        ? {
                                              character_generation_prompt:
                                                  defaultCharacterGenerationPrompt,
                                          }
                                        : {}),
                                    ...(item.character_revision_prompt ===
                                    previousCharacterRevisionPrompt
                                        ? {
                                              character_revision_prompt:
                                                  defaultCharacterRevisionPrompt,
                                          }
                                        : {}),
                                }
                                if (Object.keys(updates).length === 0) return
                                await database
                                    .update(instructs)
                                    .set(updates)
                                    .where(eq(instructs.id, item.id))
                            })
                        )
                    }

                    if (version <= 18) {
                        if (
                            persistedState.data.greeting_generation_prompt ===
                            verboseGreetingGenerationPrompt
                        )
                            persistedState.data.greeting_generation_prompt =
                                defaultGreetingGenerationPrompt
                        if (
                            persistedState.data.character_generation_prompt ===
                            verboseCharacterGenerationPrompt
                        )
                            persistedState.data.character_generation_prompt =
                                defaultCharacterGenerationPrompt
                        if (
                            persistedState.data.character_revision_prompt ===
                            verboseCharacterRevisionPrompt
                        )
                            persistedState.data.character_revision_prompt =
                                defaultCharacterRevisionPrompt

                        const entries = await database.query.instructs.findMany({
                            columns: {
                                id: true,
                                greeting_generation_prompt: true,
                                character_generation_prompt: true,
                                character_revision_prompt: true,
                            },
                        })
                        await Promise.all(
                            entries.map(async (item) => {
                                const updates = {
                                    ...(item.greeting_generation_prompt ===
                                    verboseGreetingGenerationPrompt
                                        ? {
                                              greeting_generation_prompt:
                                                  defaultGreetingGenerationPrompt,
                                          }
                                        : {}),
                                    ...(item.character_generation_prompt ===
                                    verboseCharacterGenerationPrompt
                                        ? {
                                              character_generation_prompt:
                                                  defaultCharacterGenerationPrompt,
                                          }
                                        : {}),
                                    ...(item.character_revision_prompt ===
                                    verboseCharacterRevisionPrompt
                                        ? {
                                              character_revision_prompt:
                                                  defaultCharacterRevisionPrompt,
                                          }
                                        : {}),
                                }
                                if (Object.keys(updates).length === 0) return
                                await database
                                    .update(instructs)
                                    .set(updates)
                                    .where(eq(instructs.id, item.id))
                            })
                        )
                    }

                    if (version <= 22) {
                        // v23 switches normal revisions to field-scoped edit tools.
                        // Older prompts exposed full-field updates beside edits, so
                        // models consistently chose the destructive easier option.
                        const isOutdatedRevisionPrompt = (prompt?: string) =>
                            !prompt ||
                            [
                                previousUpdatesOnlyCharacterRevisionPrompt,
                                previousEditToolCharacterRevisionPrompt,
                                previousDecisionProcedureCharacterRevisionPrompt,
                                previousHardRuleCharacterRevisionPrompt,
                            ].includes(prompt) ||
                            !prompt.includes('{"edits":{"description"')

                        if (isOutdatedRevisionPrompt(persistedState.data.character_revision_prompt))
                            persistedState.data.character_revision_prompt =
                                defaultCharacterRevisionPrompt

                        const entries = await database.query.instructs.findMany({
                            columns: {
                                id: true,
                                character_revision_prompt: true,
                            },
                        })
                        await Promise.all(
                            entries
                                .filter((item) =>
                                    isOutdatedRevisionPrompt(item.character_revision_prompt)
                                )
                                .map(async (item) => {
                                    await database
                                        .update(instructs)
                                        .set({
                                            character_revision_prompt:
                                                defaultCharacterRevisionPrompt,
                                        })
                                        .where(eq(instructs.id, item.id))
                                })
                        )
                    }

                    return persistedState
                },
            }
        )
    )

    export namespace db {
        export namespace query {
            export const instruct = async (id: number): Promise<InstructType | undefined> => {
                const instruct = await database.query.instructs.findFirst({
                    where: eq(instructs.id, id),
                })
                return instruct
            }

            export const instructList = async (): Promise<InstructListItem[] | undefined> => {
                return await database.query.instructs.findMany({
                    columns: {
                        id: true,
                        name: true,
                    },
                })
            }

            export const instructListQuery = () => {
                return readDb.query.instructs.findMany({
                    columns: {
                        id: true,
                        name: true,
                    },
                })
            }
        }

        export namespace mutate {
            export const createInstruct = async (instruct: InstructType): Promise<number> => {
                const { id, ...input } = instruct
                const [{ newid }] = await database
                    .insert(instructs)
                    .values(input)
                    .returning({ newid: instructs.id })
                return newid
            }

            export const updateInstruct = async (id: number, instruct: InstructType) => {
                await database.update(instructs).set(instruct).where(eq(instructs.id, id))
            }

            export const deleteInstruct = async (id: number) => {
                await database.delete(instructs).where(eq(instructs.id, id))
            }

            export const createSillyTavernPreset = async ({
                name,
                preset,
                pairedSamplerName,
            }: {
                name: string
                preset: SillyTavernOpenAIPreset
                pairedSamplerName: string
            }): Promise<number> => {
                const mainPrompt = preset.prompts.find((prompt) => prompt.identifier === 'main')
                const jailbreakPrompt = preset.prompts.find(
                    (prompt) => prompt.identifier === 'jailbreak'
                )
                const activeOrderId = selectDefaultOrderProfile(preset.prompt_order)
                const legacySystemFormat =
                    `${mainPrompt?.content ?? defaultInstruct.system_prompt}\n${jailbreakPrompt?.content ?? ''}`.trim() ||
                    defaultInstruct.system_prompt_format

                return await createInstruct({
                    ...defaultInstruct,
                    name: name,
                    format_mode: 'sillytavern_openai',
                    sillytavern_settings_json: JSON.stringify(preset.settings),
                    sillytavern_prompts_json: JSON.stringify(preset.prompts),
                    sillytavern_prompt_order_json: JSON.stringify(preset.prompt_order),
                    sillytavern_active_order_id: activeOrderId,
                    paired_sampler_name: pairedSamplerName,
                    system_prompt: mainPrompt?.content || defaultInstruct.system_prompt,
                    impersonation_prompt:
                        typeof preset.settings.impersonation_prompt === 'string'
                            ? preset.settings.impersonation_prompt
                            : defaultInstruct.impersonation_prompt,
                    system_prompt_format: legacySystemFormat,
                    stop_sequence: '',
                    use_common_stop: false,
                })
            }
        }
    }

    export const generateInitialDefaults = async () => {
        const list = await db.query.instructList()
        const missing = defaultInstructs.filter((item) => !list?.some((e) => e.name === item.name))
        const ids = await Promise.all(missing.map((item) => db.mutate.createInstruct(item)))
        Logger.info('Default Instructs Successfully Generated')
        return ids[0] ?? list?.[0]?.id ?? 1
    }
}

export type InstructType = Omit<typeof instructs.$inferSelect, 'id'> & { id?: number }
