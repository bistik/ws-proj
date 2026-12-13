ALTER TABLE `questions` RENAME TO `question`;

DROP INDEX `questions_worksheet_id_position_idx`;
CREATE INDEX `question_worksheet_id_position_idx` ON `question` (`worksheet_id`,`position`);

DROP INDEX `questions_worksheet_id_position_active_unique`;
CREATE UNIQUE INDEX `question_worksheet_id_position_active_unique` ON `question` (`worksheet_id`,`position`) WHERE "question"."deleted_at" is null;
