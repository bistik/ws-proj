CREATE TABLE `badge_setting` (
	`id` text PRIMARY KEY NOT NULL,
	`worksheet_id` text,
	`completion_badge_id` text NOT NULL,
	`silver_badge_id` text NOT NULL,
	`gold_badge_id` text NOT NULL,
	`created_by` text,
	`updated_by` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`worksheet_id`) REFERENCES `worksheet`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`completion_badge_id`) REFERENCES `badge`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`silver_badge_id`) REFERENCES `badge`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`gold_badge_id`) REFERENCES `badge`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`updated_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "badge_setting_id_worksheet_check" CHECK(("badge_setting"."id" = 'default') = ("badge_setting"."worksheet_id" is null)),
	CONSTRAINT "badge_setting_badge_ids_check" CHECK("badge_setting"."completion_badge_id" <> "badge_setting"."silver_badge_id" and "badge_setting"."completion_badge_id" <> "badge_setting"."gold_badge_id" and "badge_setting"."silver_badge_id" <> "badge_setting"."gold_badge_id")
);--> statement-breakpoint

CREATE UNIQUE INDEX `badge_setting_worksheet_id_unique` ON `badge_setting` (`worksheet_id`);--> statement-breakpoint

CREATE UNIQUE INDEX `badge_setting_global_unique` ON `badge_setting` ((1)) WHERE "badge_setting"."worksheet_id" is null;--> statement-breakpoint

PRAGMA foreign_keys=OFF;--> statement-breakpoint

CREATE TABLE `__new_badge` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`url` text NOT NULL,
	`created_by` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`created_by`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE set null
);--> statement-breakpoint

INSERT INTO `__new_badge`("id", "title", "url", "created_by", "created_at", "updated_at", "deleted_at") SELECT "id", "title", "url", "user_id", "created_at", "updated_at", "deleted_at" FROM `badge`;--> statement-breakpoint

DROP TABLE `badge`;--> statement-breakpoint

ALTER TABLE `__new_badge` RENAME TO `badge`;--> statement-breakpoint

PRAGMA foreign_keys=ON;--> statement-breakpoint

CREATE INDEX `badge_created_at_idx` ON `badge` (`created_at`);
