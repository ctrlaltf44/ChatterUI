CREATE TABLE `author_notes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text DEFAULT 'New Note' NOT NULL,
	`content` text DEFAULT '' NOT NULL,
	`depth` integer DEFAULT 4 NOT NULL,
	`priority` integer DEFAULT 0 NOT NULL,
	`role` text DEFAULT 'system' NOT NULL,
	`active` integer DEFAULT true NOT NULL,
	`chat_id` integer,
	`character_id` integer,
	FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`character_id`) REFERENCES `characters`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `author_notes_chat_idx` ON `author_notes` (`chat_id`);--> statement-breakpoint
CREATE INDEX `author_notes_character_idx` ON `author_notes` (`character_id`);