CREATE TABLE `track_assignment` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`track_id` text NOT NULL,
	`is_active` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`track_id`) REFERENCES `track`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint

CREATE INDEX `track_assignment_user_id_created_at_idx` ON `track_assignment` (`user_id`,`created_at`);--> statement-breakpoint

CREATE INDEX `track_assignment_track_id_idx` ON `track_assignment` (`track_id`);--> statement-breakpoint

CREATE UNIQUE INDEX `track_assignment_user_id_track_id_active_unique` ON `track_assignment` (`user_id`,`track_id`) WHERE "track_assignment"."deleted_at" is null;--> statement-breakpoint

CREATE UNIQUE INDEX `track_assignment_user_id_is_active_unique` ON `track_assignment` (`user_id`) WHERE "track_assignment"."is_active" = 1 and "track_assignment"."deleted_at" is null;
