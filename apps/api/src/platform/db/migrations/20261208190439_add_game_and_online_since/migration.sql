ALTER TABLE `server_observations` ADD `online_since` integer;--> statement-breakpoint
ALTER TABLE `server_observations` ADD `online_since_approx` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `server_observations` ADD `game_build_id` text;--> statement-breakpoint
ALTER TABLE `server_observations` ADD `game_branch` text;--> statement-breakpoint
ALTER TABLE `server_observations` ADD `game_updated_at` integer;