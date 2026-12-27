-- P4-T07: dispatch offers (one open offer per booking) and when a booking's next dispatch round may run.
CREATE TABLE `booking_offers` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`mechanic_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`status` enum('offered','accepted','rejected','expired','withdrawn') NOT NULL DEFAULT 'offered',
	`distance_m` int unsigned NOT NULL,
	`offered_at` datetime(3) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`responded_at` datetime(3),
	`open_booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS (IF(status = 'offered', RTRIM(booking_id), NULL)) STORED,
	CONSTRAINT `booking_offers_id` PRIMARY KEY(`id`),
	CONSTRAINT `booking_offers_open_booking_uq` UNIQUE(`open_booking_id`)
);
--> statement-breakpoint
ALTER TABLE `bookings` ADD `dispatch_retry_at` datetime(3);--> statement-breakpoint
ALTER TABLE `booking_offers` ADD CONSTRAINT `booking_offers_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_offers` ADD CONSTRAINT `booking_offers_mechanic_id_mechanics_id_fk` FOREIGN KEY (`mechanic_id`) REFERENCES `mechanics`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `booking_offers_mechanic_status_idx` ON `booking_offers` (`mechanic_id`,`status`);--> statement-breakpoint
CREATE INDEX `booking_offers_status_expires_idx` ON `booking_offers` (`status`,`expires_at`);--> statement-breakpoint
CREATE INDEX `booking_offers_booking_idx` ON `booking_offers` (`booking_id`);