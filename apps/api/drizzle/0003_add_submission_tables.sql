CREATE TABLE `question_submission_answers` (
	`id` text PRIMARY KEY NOT NULL,
	`question_submission_id` text NOT NULL,
	`question_answer_slot_id` text NOT NULL,
	`answer_text` text NOT NULL,
	`is_slot_correct` integer,
	FOREIGN KEY (`question_submission_id`) REFERENCES `question_submissions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_answer_slot_id`) REFERENCES `question_answer_slots`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `question_submission_answers_question_answer_slot_id_idx` ON `question_submission_answers` (`question_answer_slot_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `question_submission_answers_question_submission_id_question_answer_slot_id_unique` ON `question_submission_answers` (`question_submission_id`,`question_answer_slot_id`);--> statement-breakpoint
CREATE TABLE `question_submission_options` (
	`id` text PRIMARY KEY NOT NULL,
	`question_submission_id` text NOT NULL,
	`question_option_id` text NOT NULL,
	FOREIGN KEY (`question_submission_id`) REFERENCES `question_submissions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_option_id`) REFERENCES `question_options`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `question_submission_options_question_option_id_idx` ON `question_submission_options` (`question_option_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `question_submission_options_question_submission_id_question_option_id_unique` ON `question_submission_options` (`question_submission_id`,`question_option_id`);--> statement-breakpoint
CREATE TABLE `question_submissions` (
	`id` text PRIMARY KEY NOT NULL,
	`worksheet_submission_id` text NOT NULL,
	`question_id` text NOT NULL,
	`score_awarded` real,
	`is_correct` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`worksheet_submission_id`) REFERENCES `worksheet_submissions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `question_submissions_question_id_idx` ON `question_submissions` (`question_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `question_submissions_worksheet_submission_id_question_id_unique` ON `question_submissions` (`worksheet_submission_id`,`question_id`);--> statement-breakpoint
CREATE TABLE `worksheet_submissions` (
	`id` text PRIMARY KEY NOT NULL,
	`worksheet_id` text NOT NULL,
	`user_id` text NOT NULL,
	`status` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`submitted_at` integer,
	`graded_at` integer,
	FOREIGN KEY (`worksheet_id`) REFERENCES `worksheet`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "worksheet_submissions_status_check" CHECK("worksheet_submissions"."status" in ('in_progress', 'submitted', 'graded'))
);
--> statement-breakpoint
CREATE INDEX `worksheet_submissions_user_id_created_at_idx` ON `worksheet_submissions` (`user_id`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `worksheet_submissions_worksheet_id_user_id_unique` ON `worksheet_submissions` (`worksheet_id`,`user_id`);