ALTER TABLE `worksheet` ADD `position` integer;--> statement-breakpoint

UPDATE `worksheet`
SET `position` = (
  SELECT `ranked`.`position`
  FROM (
    SELECT `id`, row_number() OVER (
      PARTITION BY `unit_id`
      ORDER BY `created_at`, `rowid`
    ) AS `position`
    FROM `worksheet`
    WHERE `unit_id` IS NOT NULL
  ) AS `ranked`
  WHERE `ranked`.`id` = `worksheet`.`id`
)
WHERE `unit_id` IS NOT NULL;--> statement-breakpoint

CREATE UNIQUE INDEX `worksheet_unit_id_position_active_unique` ON `worksheet` (`unit_id`,`position`) WHERE "worksheet"."unit_id" is not null and "worksheet"."deleted_at" is null;
