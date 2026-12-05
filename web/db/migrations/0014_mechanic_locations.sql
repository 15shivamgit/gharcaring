-- P4-T06: mechanics' last-known location, and when they went online (for the stale-online job).
CREATE TABLE `mechanic_locations` (
	`mechanic_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`lat` decimal(9,6) NOT NULL,
	`lng` decimal(9,6) NOT NULL,
	`heading` smallint unsigned,
	`accuracy_m` smallint unsigned,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `mechanic_locations_mechanic_id` PRIMARY KEY(`mechanic_id`)
);
--> statement-breakpoint
ALTER TABLE `mechanics` ADD `online_since` datetime(3);--> statement-breakpoint
ALTER TABLE `mechanic_locations` ADD CONSTRAINT `mechanic_locations_mechanic_id_mechanics_id_fk` FOREIGN KEY (`mechanic_id`) REFERENCES `mechanics`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `mechanic_locations_lat_lng_idx` ON `mechanic_locations` (`lat`,`lng`);
--> statement-breakpoint
-- Mechanics online at deploy time get 20 minutes before the stale job looks at them.
UPDATE `mechanics` SET `online_since` = UTC_TIMESTAMP(3) WHERE `is_online` = true;
