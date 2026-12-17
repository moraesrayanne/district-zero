CREATE TABLE `player_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`name` text NOT NULL,
	`joined_at` integer NOT NULL,
	`left_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `player_sessions_name_joined_at_idx` ON `player_sessions` (`name`,`joined_at`);--> statement-breakpoint
CREATE INDEX `player_sessions_joined_at_idx` ON `player_sessions` (`joined_at`);