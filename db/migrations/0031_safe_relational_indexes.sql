-- Remove invalid association rows before enforcing the integrity already expected by the app.
DELETE FROM `character_lorebooks`
WHERE `character_id` IS NULL
   OR `lorebook_id` IS NULL
   OR NOT EXISTS (
       SELECT 1 FROM `characters` WHERE `characters`.`id` = `character_lorebooks`.`character_id`
   )
   OR NOT EXISTS (
       SELECT 1 FROM `lorebooks` WHERE `lorebooks`.`id` = `character_lorebooks`.`lorebook_id`
   );
--> statement-breakpoint
CREATE TABLE `__new_character_lorebooks` (
    `character_id` integer NOT NULL,
    `lorebook_id` integer NOT NULL,
    PRIMARY KEY (`character_id`, `lorebook_id`),
    FOREIGN KEY (`character_id`) REFERENCES `characters` (`id`) ON UPDATE no action ON DELETE cascade,
    FOREIGN KEY (`lorebook_id`) REFERENCES `lorebooks` (`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT OR IGNORE INTO `__new_character_lorebooks` (`character_id`, `lorebook_id`)
SELECT `character_lorebooks`.`character_id`, `character_lorebooks`.`lorebook_id`
FROM `character_lorebooks`
INNER JOIN `characters` ON `characters`.`id` = `character_lorebooks`.`character_id`
INNER JOIN `lorebooks` ON `lorebooks`.`id` = `character_lorebooks`.`lorebook_id`;
--> statement-breakpoint
DROP TABLE `character_lorebooks`;
--> statement-breakpoint
ALTER TABLE `__new_character_lorebooks` RENAME TO `character_lorebooks`;
--> statement-breakpoint
DELETE FROM `chat_lorebooks`
WHERE `chat_id` IS NULL
   OR `lorebook_id` IS NULL
   OR NOT EXISTS (
       SELECT 1 FROM `chats` WHERE `chats`.`id` = `chat_lorebooks`.`chat_id`
   )
   OR NOT EXISTS (
       SELECT 1 FROM `lorebooks` WHERE `lorebooks`.`id` = `chat_lorebooks`.`lorebook_id`
   );
--> statement-breakpoint
CREATE TABLE `__new_chat_lorebooks` (
    `chat_id` integer NOT NULL,
    `lorebook_id` integer NOT NULL,
    PRIMARY KEY (`chat_id`, `lorebook_id`),
    FOREIGN KEY (`chat_id`) REFERENCES `chats` (`id`) ON UPDATE no action ON DELETE cascade,
    FOREIGN KEY (`lorebook_id`) REFERENCES `lorebooks` (`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT OR IGNORE INTO `__new_chat_lorebooks` (`chat_id`, `lorebook_id`)
SELECT `chat_lorebooks`.`chat_id`, `chat_lorebooks`.`lorebook_id`
FROM `chat_lorebooks`
INNER JOIN `chats` ON `chats`.`id` = `chat_lorebooks`.`chat_id`
INNER JOIN `lorebooks` ON `lorebooks`.`id` = `chat_lorebooks`.`lorebook_id`;
--> statement-breakpoint
DROP TABLE `chat_lorebooks`;
--> statement-breakpoint
ALTER TABLE `__new_chat_lorebooks` RENAME TO `chat_lorebooks`;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `character_greetings_character_id_idx` ON `character_greetings` (`character_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `character_tags_tag_id_idx` ON `character_tags` (`tag_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `chats_character_modified_idx` ON `chats` (`character_id`, `last_modified`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `chat_entries_chat_order_idx` ON `chat_entries` (`chat_id`, `order`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `chat_swipes_entry_id_idx` ON `chat_swipes` (`entry_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `chat_attachment_entry_id_idx` ON `chat_attachment` (`chat_entry_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `lorebook_entries_lorebook_id_idx` ON `lorebook_entries` (`lorebook_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `character_lorebooks_lorebook_id_idx` ON `character_lorebooks` (`lorebook_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `chat_lorebooks_lorebook_id_idx` ON `chat_lorebooks` (`lorebook_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `model_mmproj_links_mmproj_id_idx` ON `model_mmproj_links` (`mmproj_id`);
