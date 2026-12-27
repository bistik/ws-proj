CREATE TABLE `llm_call` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`kind` text NOT NULL,
	`worksheet_id` text NOT NULL,
	`source_question_id` text NOT NULL,
	`result_question_id` text,
	`model` text NOT NULL,
	`status` text NOT NULL,
	`input_tokens` integer,
	`output_tokens` integer,
	`duration_ms` integer,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`worksheet_id`) REFERENCES `worksheet`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`source_question_id`) REFERENCES `question`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`result_question_id`) REFERENCES `question`(`id`) ON UPDATE no action ON DELETE set null
);--> statement-breakpoint

CREATE INDEX `llm_call_source_question_id_idx` ON `llm_call` (`source_question_id`);--> statement-breakpoint

CREATE INDEX `llm_call_user_id_created_at_idx` ON `llm_call` (`user_id`,`created_at`);