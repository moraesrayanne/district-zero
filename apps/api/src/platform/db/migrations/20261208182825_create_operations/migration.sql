CREATE TABLE `operations` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`kind` text NOT NULL,
	`requested_by` integer,
	`requested_by_name` text,
	`status` text NOT NULL,
	`step` text NOT NULL,
	`error_code` text,
	`lock_token` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`finished_at` integer
);
--> statement-breakpoint
CREATE INDEX `operations_running_idx` ON `operations` (`status`) WHERE status = 'running';