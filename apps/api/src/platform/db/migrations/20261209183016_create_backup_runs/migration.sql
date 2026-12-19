CREATE TABLE `backup_runs` (
	`key` text PRIMARY KEY,
	`status` text NOT NULL,
	`reason` text,
	`started_at` integer,
	`finished_at` integer,
	`observed_at` integer NOT NULL
);
