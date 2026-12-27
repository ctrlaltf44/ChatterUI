CREATE INDEX IF NOT EXISTS `characters_type_modified_idx` ON `characters` (`type`, `last_modified`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `characters_type_name_idx` ON `characters` (`type`, `name`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `characters_type_creator_idx` ON `characters` (`type`, `creator`);
