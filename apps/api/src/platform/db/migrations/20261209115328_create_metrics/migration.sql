CREATE TABLE `metric_rollups` (
	`bucket_start` integer PRIMARY KEY,
	`samples` integer NOT NULL,
	`running_samples` integer NOT NULL,
	`cpu_avg` real,
	`cpu_max` real,
	`mem_avg` real,
	`mem_max` integer,
	`mem_limit` integer,
	`net_rx_avg` real,
	`net_tx_avg` real,
	`disk_used` integer,
	`disk_total` integer
);
--> statement-breakpoint
CREATE TABLE `metric_samples` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`at` integer NOT NULL,
	`state` text NOT NULL,
	`cpu_percent` real,
	`mem_used_bytes` integer,
	`mem_limit_bytes` integer,
	`net_rx_bps` integer,
	`net_tx_bps` integer,
	`disk_used_bytes` integer,
	`disk_total_bytes` integer
);
--> statement-breakpoint
CREATE INDEX `metric_samples_at_idx` ON `metric_samples` (`at`);