ALTER TABLE `instructs` ADD `format_mode` text DEFAULT 'legacy' NOT NULL;
--> statement-breakpoint
ALTER TABLE `instructs` ADD `sillytavern_settings_json` text DEFAULT '{}' NOT NULL;
--> statement-breakpoint
ALTER TABLE `instructs` ADD `sillytavern_prompts_json` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
ALTER TABLE `instructs` ADD `sillytavern_prompt_order_json` text DEFAULT '[]' NOT NULL;
--> statement-breakpoint
ALTER TABLE `instructs` ADD `sillytavern_active_order_id` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `instructs` ADD `paired_sampler_name` text DEFAULT '' NOT NULL;
