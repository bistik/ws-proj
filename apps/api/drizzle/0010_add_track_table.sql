CREATE TABLE `track` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`user_id` text NOT NULL,
	`is_primary` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint

CREATE INDEX `track_user_id_created_at_idx` ON `track` (`user_id`,`created_at`);--> statement-breakpoint

CREATE UNIQUE INDEX `track_user_id_is_primary_active_unique` ON `track` (`user_id`) WHERE "track"."is_primary" = 1 and "track"."deleted_at" is null;--> statement-breakpoint

ALTER TABLE `unit` ADD `track_id` text REFERENCES track(id) ON DELETE set null;--> statement-breakpoint

ALTER TABLE `unit` ADD `track_position` integer;--> statement-breakpoint

CREATE INDEX `unit_track_id_idx` ON `unit` (`track_id`);
