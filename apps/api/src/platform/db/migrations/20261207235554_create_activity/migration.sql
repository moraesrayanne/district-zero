CREATE TABLE `activity` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`at` integer NOT NULL,
	`actor_user_id` integer,
	`action` text NOT NULL,
	`details` text NOT NULL,
	`ip` text
);
--> statement-breakpoint
CREATE INDEX `activity_at_idx` ON `activity` (`at`);