UPDATE `user`
SET `email_verified` = 1
WHERE EXISTS (
	SELECT 1
	FROM `account`
	WHERE `account`.`user_id` = `user`.`id`
		AND `account`.`provider_id` = 'credential'
);
