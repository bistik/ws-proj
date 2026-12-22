ALTER TABLE `question_answer_slot` ADD `answer_format` text DEFAULT 'text' NOT NULL;--> statement-breakpoint
ALTER TABLE `question_answer_slot` ADD `field_size` text DEFAULT 'medium' NOT NULL;