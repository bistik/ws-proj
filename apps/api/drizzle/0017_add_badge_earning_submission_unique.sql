CREATE UNIQUE INDEX `badge_earning_worksheet_submission_id_unique` ON `badge_earning` (`worksheet_submission_id`) WHERE "badge_earning"."worksheet_submission_id" is not null;
