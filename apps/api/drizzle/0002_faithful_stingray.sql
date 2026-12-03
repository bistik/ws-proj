CREATE TABLE `question_answer_slots` (
	`id` text PRIMARY KEY NOT NULL,
	`question_id` text NOT NULL,
	`slot_index` integer NOT NULL,
	`slot_label` text,
	`expected_answer` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `question_answer_slots_question_id_idx` ON `question_answer_slots` (`question_id`);--> statement-breakpoint
CREATE TABLE `question_options` (
	`id` text PRIMARY KEY NOT NULL,
	`question_id` text NOT NULL,
	`label` text NOT NULL,
	`position` integer NOT NULL,
	`is_correct` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `question_options_question_id_idx` ON `question_options` (`question_id`);--> statement-breakpoint
CREATE TABLE `questions` (
	`id` text PRIMARY KEY NOT NULL,
	`worksheet_id` text NOT NULL,
	`position` integer NOT NULL,
	`question_type` text NOT NULL,
	`prompt_text` text,
	`prompt_image_url` text,
	`points` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`worksheet_id`) REFERENCES `worksheet`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `questions_worksheet_id_position_idx` ON `questions` (`worksheet_id`,`position`);