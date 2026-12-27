ALTER TABLE `lorebook_entries` ADD `constant` integer DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `lorebook_entries` ADD `selective` integer DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `lorebook_entries` ADD `selective_logic` integer DEFAULT 0;
--> statement-breakpoint
ALTER TABLE `lorebook_entries` ADD `match_whole_words` integer;
