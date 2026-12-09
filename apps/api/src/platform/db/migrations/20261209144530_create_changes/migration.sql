CREATE TABLE `change_sets` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`status` text NOT NULL,
	`kind` text DEFAULT 'normal' NOT NULL,
	`undo_of` text,
	`operation_id` integer,
	`applied_keys` text,
	`created_at` integer NOT NULL,
	`applied_at` integer
);
--> statement-breakpoint
CREATE TABLE `changes` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`change_set_id` integer NOT NULL,
	`intent` text NOT NULL,
	`data` text NOT NULL,
	`target` text NOT NULL,
	`author_user_id` integer NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer NOT NULL,
	`resolved_at` integer,
	`resolved_by_user_id` integer,
	`replaced_by` integer,
	CONSTRAINT `fk_changes_change_set_id_change_sets_id_fk` FOREIGN KEY (`change_set_id`) REFERENCES `change_sets`(`id`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `change_sets_open_idx` ON `change_sets` ((1)) WHERE "change_sets"."status" IN ('pending', 'applying');--> statement-breakpoint
CREATE INDEX `changes_set_status_idx` ON `changes` (`change_set_id`,`status`);--> statement-breakpoint
CREATE INDEX `changes_target_idx` ON `changes` (`target`);