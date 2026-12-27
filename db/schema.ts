import { relations } from 'drizzle-orm'
import { index, integer, primaryKey, sqliteTable, text } from 'drizzle-orm/sqlite-core'

// TAVERN V2 SPEC

export const characters = sqliteTable(
    'characters',
    {
        id: integer('id', { mode: 'number' }).notNull().primaryKey(),
        type: text('type', { enum: ['user', 'character'] }).notNull(),

        name: text('name').notNull().default('User'),
        profile_name: text('profile_name').notNull().default(''),
        description: text('description').notNull().default(''),
        first_mes: text('first_mes').notNull().default(''),
        mes_example: text('mes_example').notNull().default(''),
        creator_notes: text('creator_notes').notNull().default(''),
        system_prompt: text('system_prompt').notNull().default(''),
        system_prompt_override_enabled: integer('system_prompt_override_enabled', {
            mode: 'boolean',
        })
            .notNull()
            .default(true),
        scenario: text('scenario').notNull().default(''),
        personality: text('personality').notNull().default(''),
        post_history_instructions: text('post_history_instructions').notNull().default(''),
        //character_book: text('character_book').default(''),
        image_id: integer('image_id', { mode: 'number' })
            .notNull()
            .$defaultFn(() => Date.now()),
        creator: text('creator').notNull().default(''),
        character_version: text('character_version').notNull().default(''),
        favorite: integer('favorite', { mode: 'boolean' }).notNull().default(false),
        last_modified: integer('last_modified', { mode: 'number' })
            .$defaultFn(() => Date.now())
            .$onUpdateFn(() => Date.now()),
        // addition 15/8/2025
        background_image: integer('background_image', { mode: 'number' }),
    },
    (table) => [
        index('characters_type_modified_idx').on(table.type, table.last_modified),
        index('characters_type_name_idx').on(table.type, table.name),
        index('characters_type_creator_idx').on(table.type, table.creator),
    ]
)

export const characterGreetings = sqliteTable(
    'character_greetings',
    {
        id: integer('id', { mode: 'number' }).notNull().primaryKey(),
        character_id: integer('character_id')
            .notNull()
            .references(() => characters.id, { onDelete: 'cascade' }),
        greeting: text('greeting').notNull(),
    },
    (table) => [index('character_greetings_character_id_idx').on(table.character_id)]
)

export const tags = sqliteTable('tags', {
    id: integer('id', { mode: 'number' }).notNull().primaryKey(),
    tag: text('tag').notNull().unique(),
})

export const characterTags = sqliteTable(
    'character_tags',
    {
        character_id: integer('character_id', { mode: 'number' })
            .notNull()
            .references(() => characters.id, { onDelete: 'cascade' }),
        tag_id: integer('tag_id', { mode: 'number' })
            .notNull()
            .references(() => tags.id, { onDelete: 'cascade' }),
    },
    (table) => [
        primaryKey({ columns: [table.character_id, table.tag_id] }),
        index('character_tags_tag_id_idx').on(table.tag_id),
    ]
)

export const characterRelations = relations(characters, ({ many }) => ({
    alternate_greetings: many(characterGreetings),
    tags: many(characterTags),
    lorebooks: many(characterLorebooks),
    chats: many(chats),
}))

export const greetingsRelations = relations(characterGreetings, ({ one }) => ({
    character_id: one(characters, {
        fields: [characterGreetings.character_id],
        references: [characters.id],
    }),
}))

export const characterTagsRelations = relations(characterTags, ({ one }) => ({
    tag: one(tags, {
        fields: [characterTags.tag_id],
        references: [tags.id],
    }),
    character: one(characters, {
        fields: [characterTags.character_id],
        references: [characters.id],
    }),
}))

export const tagsRelations = relations(tags, ({ many }) => ({
    characters: many(characterTags),
}))

// CHATS

export const chats = sqliteTable(
    'chats',
    {
        id: integer('id', { mode: 'number' }).primaryKey().notNull(),
        create_date: integer('create_date', { mode: 'timestamp' })
            .notNull()
            .$defaultFn(() => new Date()),
        character_id: integer('character_id', { mode: 'number' })
            .notNull()
            .references(() => characters.id, { onDelete: 'cascade' }),
        user_id: integer('user_id', { mode: 'number' }),
        last_modified: integer('last_modified', { mode: 'number' })
            .$defaultFn(() => Date.now())
            .$onUpdateFn(() => Date.now()),
        name: text('name').notNull().default('New Chat'),
        scroll_offset: integer('scroll_offset', { mode: 'number' }).notNull().default(0),
        // Send summaries in place of the messages they cover.
        use_summaries: integer('use_summaries', { mode: 'boolean' }).notNull().default(true),
        summary_notice_dismissed: integer('summary_notice_dismissed', { mode: 'boolean' })
            .notNull()
            .default(false),
    },
    (table) => [index('chats_character_modified_idx').on(table.character_id, table.last_modified)]
)

export const chatEntries = sqliteTable(
    'chat_entries',
    {
        id: integer('id', { mode: 'number' }).primaryKey({ autoIncrement: true }),
        chat_id: integer('chat_id', { mode: 'number' })
            .notNull()
            .references(() => chats.id, { onDelete: 'cascade' }),
        is_user: integer('is_user', { mode: 'boolean' }).notNull(),
        name: text('name').notNull(),
        order: integer('order').notNull(),
        swipe_id: integer('swipe_id', { mode: 'number' }).default(0).notNull(),
    },
    (table) => [index('chat_entries_chat_order_idx').on(table.chat_id, table.order)]
)

export const chatSwipes = sqliteTable(
    'chat_swipes',
    {
        id: integer('id', { mode: 'number' }).primaryKey({ autoIncrement: true }),
        entry_id: integer('entry_id', { mode: 'number' })
            .notNull()
            .references(() => chatEntries.id, { onDelete: 'cascade' }),
        swipe: text('swipe').notNull().default(''),

        send_date: integer('send_date', { mode: 'timestamp' })
            .notNull()
            .$defaultFn(() => new Date()),

        gen_started: integer('gen_started', { mode: 'timestamp' })
            .notNull()
            .$defaultFn(() => new Date()),

        gen_finished: integer('gen_finished', { mode: 'timestamp' })
            .notNull()
            .$defaultFn(() => new Date()),
        timings: text('timings', { mode: 'json' }).$type<CompletionTimings>(),
    },
    (table) => [index('chat_swipes_entry_id_idx').on(table.entry_id)]
)

export const chatsRelations = relations(chats, ({ many, one }) => ({
    messages: many(chatEntries),
    lorebooks: many(chatLorebooks),
    character: one(characters, {
        fields: [chats.character_id],
        references: [characters.id],
    }),
}))

export const chatEntriesRelations = relations(chatEntries, ({ one, many }) => ({
    chat: one(chats, {
        fields: [chatEntries.chat_id],
        references: [chats.id],
    }),
    swipes: many(chatSwipes),
    attachments: many(chatAttachments),
}))

export const swipesRelations = relations(chatSwipes, ({ one }) => ({
    entry: one(chatEntries, {
        fields: [chatSwipes.entry_id],
        references: [chatEntries.id],
    }),
}))

export const chatAttachments = sqliteTable(
    'chat_attachment',
    {
        id: integer('id', { mode: 'number' }).primaryKey({ autoIncrement: true }),
        chat_entry_id: integer('chat_entry_id', { mode: 'number' })
            .notNull()
            .references(() => chatEntries.id, { onDelete: 'cascade' }),
        uri: text('uri').notNull(),
        type: text('type', { enum: ['audio', 'image', 'document'] }).notNull(),
        mime_type: text('mime_type').notNull(),
        name: text('name').notNull(),
        size: integer('size').notNull().default(0),
    },
    (table) => [index('chat_attachment_entry_id_idx').on(table.chat_entry_id)]
)

export const mediaAttachmentsRelations = relations(chatAttachments, ({ one }) => ({
    entry: one(chatEntries, {
        fields: [chatAttachments.chat_entry_id],
        references: [chatEntries.id],
    }),
}))

// INSTRUCT

const defaultSystemPrompt =
    '{{system_prefix}}{{system_prompt}}\n{{character_desc}}\n{{personality}}\n{{scenario}}\n{{user_desc}}{{system_suffix}}'
const defaultImpersonationPrompt =
    "Write {{user}}'s next reply in a chat between {{char}} and {{user}}. Do not write for {{char}}. Use this outline if provided: {{user_prompt}}"
const defaultGreetingGenerationPrompt = `Write a functional scene-starting greeting for {{char}} and {{user}}. Establish location, immediate situation, relationship context, characteristic behavior, forward pressure, and natural openings for {{user}}. Follow the required direction visibly. Use {{char}} and {{user}} macros, *action and narration*, and "spoken dialogue". Never write {{user}}'s dialogue, thoughts, feelings, decisions, consent, or actions. Output only the greeting text.

Required direction:
{{user_prompt}}`
const defaultCharacterGenerationPrompt = `Create a complete Character Card V2 from this brief. Build a reusable behavioral engine with concrete voice, motives, habits, reactions, limitations, and scene-driving behavior. Use the literal primary name only in name; use {{char}} and {{user}} elsewhere. Preserve user agency, avoid filler and duplicated fields, make first_mes an interactive scene starter, and leave system fields blank unless useful. Return only valid Character Card V2 JSON.

User brief:
{{user_prompt}}`
const defaultCharacterRevisionPrompt = `Revise the attached card while preserving unrelated strong material. Apply changes consistently, remove contradictions, preserve user agency, use {{char}} and {{user}} macros, and return only valid JSON containing an updates object with changed fields.

Revision instruction:
{{user_prompt}}`

export const instructs = sqliteTable('instructs', {
    id: integer('id', { mode: 'number' }).primaryKey(),
    name: text('name').notNull(),

    system_prompt: text('system_prompt').notNull(),
    system_prefix: text('system_prefix').notNull(),
    system_suffix: text('system_suffix').notNull(),
    input_prefix: text('inpput_prefix').notNull(),
    input_suffix: text('input_suffix').notNull(),
    output_suffix: text('output_suffix').notNull(),
    output_prefix: text('output_prefix').notNull(),
    stop_sequence: text('stop_sequence').notNull(),
    activation_regex: text('activation_regex').notNull(),
    user_alignment_message: text('user_alignment_message').notNull(),
    wrap: integer('wrap', { mode: 'boolean' }).notNull(),
    macro: integer('macro', { mode: 'boolean' }).notNull(),
    names: integer('names', { mode: 'boolean' }).notNull(),
    names_force_groups: integer('names_force_groups', { mode: 'boolean' }).notNull(),

    // Additions 3/7/2024, v2
    timestamp: integer('timestamp', { mode: 'boolean' }).notNull().default(false),
    examples: integer('examples', { mode: 'boolean' }).notNull().default(true),
    format_type: integer('format_type').notNull().default(0),

    // additions 22/9/2024, v3
    last_output_prefix: text('last_output_prefix').notNull().default(''),

    // additions 17/10/2024 v4
    scenario: integer('scenario', { mode: 'boolean' }).notNull().default(true),
    personality: integer('personality', { mode: 'boolean' }).notNull().default(true),

    // additions 5/5/2025 v5
    hide_think_tags: integer('hide_think_tags', { mode: 'boolean' }).notNull().default(true),
    use_common_stop: integer('use_common_stop', { mode: 'boolean' }).notNull().default(true),

    // additions 22/5/2025 v6
    send_images: integer('send_images', { mode: 'boolean' }).notNull().default(true),
    send_audio: integer('send_audio', { mode: 'boolean' }).notNull().default(true),
    send_documents: integer('send_documents', { mode: 'boolean' }).notNull().default(true),
    last_image_only: integer('last_image_only', { mode: 'boolean' }).notNull().default(true),

    // additions 21/7/2025 v7
    system_prompt_format: text('system_prompt_format').notNull().default(defaultSystemPrompt),

    // fork additions
    impersonation_prompt: text('impersonation_prompt')
        .notNull()
        .default(defaultImpersonationPrompt),
    greeting_generation_prompt: text('greeting_generation_prompt')
        .notNull()
        .default(defaultGreetingGenerationPrompt),
    character_generation_prompt: text('character_generation_prompt')
        .notNull()
        .default(defaultCharacterGenerationPrompt),
    character_revision_prompt: text('character_revision_prompt')
        .notNull()
        .default(defaultCharacterRevisionPrompt),

    // SillyTavern OpenAI prompt-manager preset support
    format_mode: text('format_mode').notNull().default('legacy'),
    sillytavern_settings_json: text('sillytavern_settings_json').notNull().default('{}'),
    sillytavern_prompts_json: text('sillytavern_prompts_json').notNull().default('[]'),
    sillytavern_prompt_order_json: text('sillytavern_prompt_order_json').notNull().default('[]'),
    sillytavern_active_order_id: text('sillytavern_active_order_id').notNull().default(''),
    paired_sampler_name: text('paired_sampler_name').notNull().default(''),
})

// LOREBOOKS

export const lorebooks = sqliteTable('lorebooks', {
    id: integer('id', { mode: 'number' }).primaryKey(),
    name: text('name').notNull(),
    description: text('description').notNull(),
    scanDepth: integer('scan_depth'),
    tokenBudget: integer('token_budget'),
    recursiveScanning: integer('recursive_scanning', { mode: 'boolean' }).default(false),
    // Applies to every chat without linking.
    global: integer('global', { mode: 'boolean' }).notNull().default(false),
})

export const lorebookEntries = sqliteTable(
    'lorebook_entries',
    {
        id: integer('id', { mode: 'number' }).primaryKey({ autoIncrement: true }),
        lorebook_id: integer('lorebook_id', { mode: 'number' })
            .notNull()
            .references(() => lorebooks.id, { onDelete: 'cascade' }),
        keys: text('keys').notNull(),
        secondary_keys: text('secondary_keys').notNull().default('[]'),
        content: text('content').notNull(),
        enable: integer('enable', { mode: 'boolean' }).default(true),
        constant: integer('constant', { mode: 'boolean' }).default(false),
        selective: integer('selective', { mode: 'boolean' }).default(false),
        selective_logic: integer('selective_logic').default(0),
        insertion_order: integer('insertion_order').default(100),
        position: integer('position').notNull().default(0),
        case_sensitive: integer('case_sensitive', { mode: 'boolean' }).default(true),
        match_whole_words: integer('match_whole_words', { mode: 'boolean' }),

        name: text('name').notNull(),
        priority: integer('priority').default(100),
    },
    (table) => [index('lorebook_entries_lorebook_id_idx').on(table.lorebook_id)]
)

export const characterLorebooks = sqliteTable(
    'character_lorebooks',
    {
        character_id: integer('character_id', { mode: 'number' })
            .notNull()
            .references(() => characters.id, { onDelete: 'cascade' }),
        lorebook_id: integer('lorebook_id', { mode: 'number' })
            .notNull()
            .references(() => lorebooks.id, { onDelete: 'cascade' }),
    },
    (table) => [
        primaryKey({ columns: [table.character_id, table.lorebook_id] }),
        index('character_lorebooks_lorebook_id_idx').on(table.lorebook_id),
    ]
)

export const chatLorebooks = sqliteTable(
    'chat_lorebooks',
    {
        chat_id: integer('chat_id', { mode: 'number' })
            .notNull()
            .references(() => chats.id, { onDelete: 'cascade' }),
        lorebook_id: integer('lorebook_id', { mode: 'number' })
            .notNull()
            .references(() => lorebooks.id, { onDelete: 'cascade' }),
    },
    (table) => [
        primaryKey({ columns: [table.chat_id, table.lorebook_id] }),
        index('chat_lorebooks_lorebook_id_idx').on(table.lorebook_id),
    ]
)

export const lorebooksRelations = relations(lorebooks, ({ many }) => ({
    entries: many(lorebookEntries),
    lorebooks: many(characterLorebooks),
    chatLorebooks: many(chatLorebooks),
}))

export const lorebookEntriesRelations = relations(lorebookEntries, ({ one }) => ({
    lorebook: one(lorebooks, {
        fields: [lorebookEntries.lorebook_id],
        references: [lorebooks.id],
    }),
}))

export const characterLorebooksRelations = relations(characterLorebooks, ({ one }) => ({
    character: one(characters, {
        fields: [characterLorebooks.character_id],
        references: [characters.id],
    }),
    lorebook: one(lorebooks, {
        fields: [characterLorebooks.lorebook_id],
        references: [lorebooks.id],
    }),
}))

export const chatLorebooksRelations = relations(chatLorebooks, ({ one }) => ({
    chat: one(chats, {
        fields: [chatLorebooks.chat_id],
        references: [chats.id],
    }),
    lorebook: one(lorebooks, {
        fields: [chatLorebooks.lorebook_id],
        references: [lorebooks.id],
    }),
}))

// TODO:

////// group chats - 2 tables

// export const groupChats = sqliteTable('group_chats', {})

// export const characterGroupChats = sqliteTable('character_group_chats', {})

// Model Data

export const model_data = sqliteTable('model_data', {
    id: integer('id', { mode: 'number' }).primaryKey({ autoIncrement: true }),
    file: text('file').notNull().unique(),
    name: text('name').notNull(),
    file_path: text('file_path').notNull().unique().default(''),
    file_size: integer('file_size').notNull().default(0),
    params: text('params').notNull(),
    quantization: text('quantization').notNull(),
    context_length: integer('context_length').notNull(),
    architecture: text('architecture').notNull(),
    create_date: integer('create_date', { mode: 'number' })
        .$defaultFn(() => Date.now())
        .notNull(),
    last_modified: integer('last_modified', { mode: 'number' })
        .$defaultFn(() => Date.now())
        .notNull()
        .$onUpdateFn(() => Date.now()),
})

export const model_mmproj_links = sqliteTable(
    'model_mmproj_links',
    {
        model_id: integer('model_id', { mode: 'number' })
            .notNull()
            .references(() => model_data.id, { onDelete: 'cascade' }),

        mmproj_id: integer('mmproj_id', { mode: 'number' })
            .notNull()
            .references(() => model_data.id, { onDelete: 'cascade' }),
    },
    (table) => [
        primaryKey({ columns: [table.model_id, table.mmproj_id] }),
        index('model_mmproj_links_mmproj_id_idx').on(table.mmproj_id),
    ]
)

export const modelDataRelations = relations(model_data, ({ one }) => ({
    mmprojLink: one(model_mmproj_links, {
        relationName: 'model_to_mmproj',
        fields: [model_data.id],
        references: [model_mmproj_links.model_id],
    }),
    modelLink: one(model_mmproj_links, {
        relationName: 'mmproj_to_model',
        fields: [model_data.id],
        references: [model_mmproj_links.mmproj_id],
    }),
}))

// SUMMARIES

// Covers chat entries start..end (inclusive, by entry id). source_key records the
// entry:swipe pairs it was made from, so edits and reswipes can be detected.
export const chatSummaries = sqliteTable(
    'chat_summaries',
    {
        id: integer('id', { mode: 'number' }).primaryKey({ autoIncrement: true }),
        chat_id: integer('chat_id', { mode: 'number' })
            .notNull()
            .references(() => chats.id, { onDelete: 'cascade' }),
        content: text('content').notNull().default(''),
        start_entry_id: integer('start_entry_id', { mode: 'number' }).notNull(),
        end_entry_id: integer('end_entry_id', { mode: 'number' }).notNull(),
        source_key: text('source_key').notNull().default(''),
        enabled: integer('enabled', { mode: 'boolean' }).notNull().default(true),
        created_at: integer('created_at', { mode: 'number' })
            .notNull()
            .$defaultFn(() => Date.now()),
    },
    (table) => [index('chat_summaries_chat_idx').on(table.chat_id)]
)

export type ChatSummaryType = typeof chatSummaries.$inferSelect

// AUTHOR NOTES

// A note with no chat_id and no character_id is global.
export const authorNotes = sqliteTable(
    'author_notes',
    {
        id: integer('id', { mode: 'number' }).primaryKey({ autoIncrement: true }),
        name: text('name').notNull().default('New Note'),
        content: text('content').notNull().default(''),
        depth: integer('depth', { mode: 'number' }).notNull().default(4),
        priority: integer('priority', { mode: 'number' }).notNull().default(0),
        role: text('role', { enum: ['system', 'user', 'assistant'] })
            .notNull()
            .default('system'),
        active: integer('active', { mode: 'boolean' }).notNull().default(true),
        chat_id: integer('chat_id', { mode: 'number' }).references(() => chats.id, {
            onDelete: 'cascade',
        }),
        character_id: integer('character_id', { mode: 'number' }).references(() => characters.id, {
            onDelete: 'cascade',
        }),
    },
    (table) => [
        index('author_notes_chat_idx').on(table.chat_id),
        index('author_notes_character_idx').on(table.character_id),
    ]
)

export type AuthorNoteType = typeof authorNotes.$inferSelect

// Types

export type ModelDataType = typeof model_data.$inferSelect
export type ChatSwipe = typeof chatSwipes.$inferSelect
export type ChatEntryType = typeof chatEntries.$inferSelect
export type ChatType = typeof chats.$inferSelect
export type ChatAttachmentType = typeof chatAttachments.$inferSelect

export type CompletionTimings = {
    predicted_per_token_ms: number
    predicted_per_second: number | null
    predicted_ms: number
    predicted_n: number

    prompt_per_token_ms: number
    prompt_per_second: number | null
    prompt_ms: number
    prompt_n: number
}
