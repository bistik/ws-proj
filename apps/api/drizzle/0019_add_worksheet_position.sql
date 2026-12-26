ALTER TABLE `worksheet` ADD `position` integer;--> statement-breakpoint

UPDATE `worksheet` SET `position` = (
	SELECT `rank` FROM (
		SELECT `rowid`, row_number() over (
			partition by `unit_id`
			order by `created_at`, `rowid`
		) AS `rank`
		FROM `worksheet`
		WHERE `unit_id` IS NOT NULL
	) AS `ranked`
	WHERE `ranked`.`rowid` = `worksheet`.`rowid`
) WHERE `unit_id` IS NOT NULL;--> statement-breakpoint

CREATE UNIQUE INDEX `worksheet_unit_id_position_active_unique` ON `worksheet` (`unit_id`,`position`) WHERE "worksheet"."unit_id" is not null and "worksheet"."deleted_at" is null;
