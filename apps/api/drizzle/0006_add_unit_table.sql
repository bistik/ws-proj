CREATE TABLE `unit` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`user_id` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);--> statement-breakpoint

CREATE INDEX `unit_user_id_created_at_idx` ON `unit` (`user_id`,`created_at`);--> statement-breakpoint

ALTER TABLE `worksheet` ADD `unit_id` text REFERENCES unit(id) ON DELETE set null;--> statement-breakpoint

CREATE INDEX `worksheet_unit_id_idx` ON `worksheet` (`unit_id`);
