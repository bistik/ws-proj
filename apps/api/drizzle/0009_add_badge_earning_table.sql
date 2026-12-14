CREATE TABLE `badge_earning` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`badge_id` text NOT NULL,
	`worksheet_submission_id` text,
	`earned_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`badge_id`) REFERENCES `badge`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`worksheet_submission_id`) REFERENCES `worksheet_submissions`(`id`) ON UPDATE no action ON DELETE set null
);--> statement-breakpoint

CREATE INDEX `badge_earning_user_id_badge_id_idx` ON `badge_earning` (`user_id`,`badge_id`);--> statement-breakpoint

CREATE INDEX `badge_earning_user_id_earned_at_idx` ON `badge_earning` (`user_id`,`earned_at`);