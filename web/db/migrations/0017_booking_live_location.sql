-- P5-T01: the mechanic's latest point while travelling (one row per on_the_way/arrived booking; no history, ADR-007).
CREATE TABLE `booking_live_location` (
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`lat` decimal(9,6) NOT NULL,
	`lng` decimal(9,6) NOT NULL,
	`heading` smallint unsigned,
	`speed_kmh` smallint unsigned,
	`accuracy_m` smallint unsigned,
	`updated_at` datetime(3) NOT NULL,
	CONSTRAINT `booking_live_location_booking_id` PRIMARY KEY(`booking_id`)
);
--> statement-breakpoint
ALTER TABLE `booking_live_location` ADD CONSTRAINT `booking_live_location_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;