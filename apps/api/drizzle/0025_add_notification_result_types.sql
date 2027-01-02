PRAGMA foreign_keys=OFF;--> statement-breakpoint

CREATE TABLE `__new_notification` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`type` text NOT NULL,
	`entity_id` text NOT NULL,
	`read_at` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "notification_type_check" CHECK("__new_notification"."type" in ('follow_request', 'track_share_request', 'follow_request_accepted', 'follow_request_declined', 'track_share_request_accepted', 'track_share_request_declined'))
);--> statement-breakpoint

INSERT INTO `__new_notification`("id", "user_id", "actor_id", "type", "entity_id", "read_at", "created_at") SELECT "id", "user_id", "actor_id", "type", "entity_id", "read_at", "created_at" FROM `notification`;--> statement-breakpoint

DROP TABLE `notification`;--> statement-breakpoint

ALTER TABLE `__new_notification` RENAME TO `notification`;--> statement-breakpoint

PRAGMA foreign_keys=ON;--> statement-breakpoint

CREATE INDEX `notification_user_id_created_at_idx` ON `notification` (`user_id`,`created_at`);
