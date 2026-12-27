UPDATE `instructs`
SET `greeting_generation_prompt` = 'Write a new alternate starting message for {{char}} in a chat with {{user}}.

Use the character definition and existing greetings to match {{char}}''s voice and opening style.

The user direction is mandatory scene direction. Follow every concrete event, action, mood, relationship detail, and constraint it gives unless it directly conflicts with the character card. Show the requested situation happening in the greeting instead of merely mentioning or summarizing it.

Do not copy existing greetings. Do not write as {{user}}. Do not include speaker labels, analysis, markdown, or commentary. Only output the greeting message.

User direction:
{{user_prompt}}'
WHERE `greeting_generation_prompt` = 'Write a new alternate starting message for {{char}} in a chat with {{user}}.

Use the character definition and existing greetings to match {{char}}''s voice and opening style. Do not copy existing greetings. Do not write as {{user}}. Only output the greeting message.

User direction:
{{user_prompt}}';
