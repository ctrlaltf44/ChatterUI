ALTER TABLE `instructs` ADD `character_generation_prompt` text DEFAULT 'Create a new roleplay character card from the user''s request.

Return only valid JSON with this exact shape:
{
  "name": "Character name",
  "description": "Physical description and core identity",
  "personality": "Personality, behavior, motivations, and speech style",
  "scenario": "Roleplay setup and relationship to {{user}}",
  "first_mes": "The character''s first greeting message",
  "mes_example": "Optional example dialogue",
  "creator_notes": "Optional notes for the user",
  "system_prompt": "Optional character-specific system prompt",
  "post_history_instructions": "Optional post-history instructions",
  "tags": ["optional", "tags"]
}

Do not include markdown fences or commentary.

User request:
{{user_prompt}}' NOT NULL;
--> statement-breakpoint
ALTER TABLE `instructs` ADD `character_revision_prompt` text DEFAULT 'Revise the current character draft using the user''s instruction.

Return only valid JSON with this exact shape:
{
  "updates": {
    "field_name": "replacement value"
  }
}

Only include fields that need to change. Valid text fields are name, description, personality, scenario, first_mes, mes_example, creator_notes, system_prompt, and post_history_instructions. The tags field must be an array of strings. Do not include markdown fences or commentary.

User instruction:
{{user_prompt}}' NOT NULL;
