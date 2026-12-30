ALTER TABLE `track_assignment` ADD `accepted_at` integer;--> statement-breakpoint

UPDATE `track_assignment` SET `accepted_at` = `created_at` WHERE `deleted_at` IS NULL;
