CREATE TABLE `webhook_events` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`provider` enum('razorpay') NOT NULL,
	`event_id` varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`event` varchar(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`entity_id` varchar(40) CHARACTER SET ascii COLLATE ascii_bin,
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`outcome` enum('applied','ignored') NOT NULL,
	`note` varchar(100) CHARACTER SET ascii COLLATE ascii_bin,
	`received_at` datetime(3) NOT NULL,
	CONSTRAINT `webhook_events_id` PRIMARY KEY(`id`),
	CONSTRAINT `webhook_events_provider_event_uq` UNIQUE(`provider`,`event_id`)
);
--> statement-breakpoint
ALTER TABLE `payments` ADD `refunded_paise` int unsigned DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `webhook_events` ADD CONSTRAINT `webhook_events_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `webhook_events_entity_idx` ON `webhook_events` (`event`,`entity_id`);--> statement-breakpoint
CREATE INDEX `webhook_events_booking_idx` ON `webhook_events` (`booking_id`);--> statement-breakpoint
CREATE INDEX `webhook_events_received_idx` ON `webhook_events` (`received_at`);--> statement-breakpoint
CREATE INDEX `payments_order_idx` ON `payments` (`razorpay_order_id`);