ALTER TABLE `operations` ADD `start_attempt_at` integer;--> statement-breakpoint
ALTER TABLE `operations` ADD `saw_download` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `operations` ADD `failure_reason` text;--> statement-breakpoint
ALTER TABLE `operations` ADD `failure_at` integer;--> statement-breakpoint
ALTER TABLE `operations` ADD `failure_lines` text;