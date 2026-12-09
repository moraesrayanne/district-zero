CREATE TABLE `mod_load_checks` (
	`mod_id` text PRIMARY KEY,
	`status` text NOT NULL,
	`checked_at` integer NOT NULL,
	`run_id` text NOT NULL
);
