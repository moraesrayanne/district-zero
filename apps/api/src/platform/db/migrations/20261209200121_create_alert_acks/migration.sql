CREATE TABLE `alert_acks` (
	`alert_id` text PRIMARY KEY,
	`user_id` integer NOT NULL,
	`acked_at` integer NOT NULL
);
