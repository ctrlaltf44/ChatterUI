ALTER TABLE `instructs` ADD `greeting_generation_prompt` text DEFAULT 'Write a new alternate starting message for {{char}} in a chat with {{user}}.

Use the character definition and existing greetings to match {{char}}''s voice and opening style. Do not copy existing greetings. Do not write as {{user}}. Only output the greeting message.

User direction:
{{user_prompt}}' NOT NULL;
