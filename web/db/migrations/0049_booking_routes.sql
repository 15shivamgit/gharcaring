CREATE TABLE `booking_routes` (
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`path` json,
	`steps` json,
	`distance_m` int unsigned,
	`duration_s` int unsigned,
	`fetched_at` datetime(3),
	`calls` tinyint unsigned NOT NULL DEFAULT 0,
	`last_call_at` datetime(3),
	CONSTRAINT `booking_routes_booking_id` PRIMARY KEY(`booking_id`)
);
--> statement-breakpoint
ALTER TABLE `booking_routes` ADD CONSTRAINT `booking_routes_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;