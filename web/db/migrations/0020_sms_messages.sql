CREATE TABLE `sms_messages` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`user_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`template` varchar(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`status` enum('pending','sent','failed','skipped') NOT NULL DEFAULT 'pending',
	`attempts` tinyint unsigned NOT NULL DEFAULT 0,
	`tried_at` datetime(3),
	`sent_at` datetime(3),
	`provider_ref` varchar(64) CHARACTER SET ascii COLLATE ascii_bin,
	`error` varchar(100) CHARACTER SET ascii COLLATE ascii_bin,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `sms_messages_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `sms_messages` ADD CONSTRAINT `sms_messages_user_id_profiles_id_fk` FOREIGN KEY (`user_id`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sms_messages` ADD CONSTRAINT `sms_messages_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `sms_messages_status_created_idx` ON `sms_messages` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `sms_messages_booking_created_idx` ON `sms_messages` (`booking_id`,`created_at`);