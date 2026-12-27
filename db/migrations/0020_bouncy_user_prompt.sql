UPDATE `instructs`
SET `impersonation_prompt` = `impersonation_prompt` || ' Use this outline if provided: {{user_prompt}}'
WHERE `impersonation_prompt` NOT LIKE '%user_prompt%';
