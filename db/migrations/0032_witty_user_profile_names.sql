ALTER TABLE `characters` ADD `profile_name` text DEFAULT '' NOT NULL;
--> statement-breakpoint
UPDATE `characters`
SET `profile_name` = `name`
WHERE `type` = 'user' AND trim(`profile_name`) = '';
