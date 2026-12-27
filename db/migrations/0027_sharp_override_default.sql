UPDATE `characters`
SET `system_prompt_override_enabled` = true
WHERE trim(`system_prompt`) != '';
