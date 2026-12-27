CREATE TABLE `chat_lorebooks` (
	`chat_id` integer,
	`lorebook_id` integer,
	PRIMARY KEY(`chat_id`, `lorebook_id`),
	FOREIGN KEY (`chat_id`) REFERENCES `chats`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`lorebook_id`) REFERENCES `lorebooks`(`id`) ON UPDATE no action ON DELETE cascade
);
