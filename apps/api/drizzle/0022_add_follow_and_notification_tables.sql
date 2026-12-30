CREATE TABLE `follow` (
	`id` text PRIMARY KEY NOT NULL,
	`requester_id` text NOT NULL,
	`addressee_id` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`accepted_at` integer,
	FOREIGN KEY (`requester_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`addressee_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "follow_no_self_check" CHECK("follow"."requester_id" <> "follow"."addressee_id"),
	CONSTRAINT "follow_status_check" CHECK("follow"."status" in ('pending', 'accepted'))
);--> statement-breakpoint

CREATE UNIQUE INDEX `follow_pair_unique` ON `follow` (min("requester_id", "addressee_id"), max("requester_id", "addressee_id"));--> statement-breakpoint

CREATE INDEX `follow_addressee_id_status_idx` ON `follow` (`addressee_id`,`status`);--> statement-breakpoint

CREATE INDEX `follow_requester_id_status_idx` ON `follow` (`requester_id`,`status`);--> statement-breakpoint

CREATE TABLE `notification` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`actor_id` text NOT NULL,
	`type` text NOT NULL,
	`entity_id` text NOT NULL,
	`read_at` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`actor_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "notification_type_check" CHECK("notification"."type" in ('follow_request', 'track_share_request'))
);--> statement-breakpoint

CREATE INDEX `notification_user_id_created_at_idx` ON `notification` (`user_id`,`created_at`);
