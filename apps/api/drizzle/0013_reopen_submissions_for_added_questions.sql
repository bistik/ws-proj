-- Reopen finished submissions that hold an unanswered active question.
UPDATE `worksheet_submission`
SET `status` = 'in_progress',
	`submitted_at` = NULL,
	`graded_at` = NULL,
	`updated_at` = (unixepoch())
WHERE `status` IN ('submitted', 'graded')
	AND EXISTS (
		SELECT 1
		FROM `question`
		WHERE `question`.`worksheet_id` = `worksheet_submission`.`worksheet_id`
			AND `question`.`deleted_at` IS NULL
			AND NOT EXISTS (
				SELECT 1
				FROM `question_submission`
				WHERE `question_submission`.`worksheet_submission_id` = `worksheet_submission`.`id`
					AND `question_submission`.`question_id` = `question`.`id`
			)
	);
