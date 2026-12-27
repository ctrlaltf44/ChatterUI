CREATE TABLE `chat_summaries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`chat_id` integer NOT NULL,
	`content` text DEFAULT '' NOT NULL,
	`start_entry_id` integer NOT NULL,
	`end_entry_id` integer NOT NULL,
	`source_key` text DEFAULT '' NOT NULL,
	`enabled` integer DEFAULT true NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `chat_summaries_chat_idx` ON `chat_summaries` (`chat_id`);--> statement-breakpoint
ALTER TABLE `chats` ADD `use_summaries` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `chats` ADD `summary_notice_dismissed` integer DEFAULT false NOT NULL;