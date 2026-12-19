CREATE TABLE `server_observations` (
	`id` integer PRIMARY KEY,
	`started_at` integer,
	`restart_count` integer NOT NULL,
	`last_status` text NOT NULL,
	`updated_at` integer NOT NULL
);
