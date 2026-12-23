CREATE TABLE `mechanic_weekly_off` (
	`mechanic_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`weekday` tinyint unsigned NOT NULL,
	`time_slot` enum('09_12','12_15','15_18','18_20') NOT NULL,
	CONSTRAINT `mechanic_weekly_off_mechanic_id_weekday_time_slot_pk` PRIMARY KEY(`mechanic_id`,`weekday`,`time_slot`)
);
--> statement-breakpoint
ALTER TABLE `mechanic_weekly_off` ADD CONSTRAINT `mechanic_weekly_off_mechanic_id_mechanics_id_fk` FOREIGN KEY (`mechanic_id`) REFERENCES `mechanics`(`id`) ON DELETE restrict ON UPDATE no action;