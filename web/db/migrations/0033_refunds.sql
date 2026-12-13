CREATE TABLE `refunds` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`payment_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`amount_paise` int unsigned NOT NULL,
	`status` enum('requested','pending','processed','failed') NOT NULL,
	`razorpay_refund_id` varchar(40) CHARACTER SET ascii COLLATE ascii_bin,
	`reason` varchar(500),
	`error` varchar(60) CHARACTER SET ascii COLLATE ascii_bin,
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`processed_at` datetime(3),
	CONSTRAINT `refunds_id` PRIMARY KEY(`id`),
	CONSTRAINT `refunds_razorpay_refund_id_unique` UNIQUE(`razorpay_refund_id`)
);
--> statement-breakpoint
ALTER TABLE `bookings` ADD `fee_carried_to` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refunds` ADD CONSTRAINT `refunds_created_by_profiles_id_fk` FOREIGN KEY (`created_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `refunds_payment_idx` ON `refunds` (`payment_id`);--> statement-breakpoint
CREATE INDEX `refunds_booking_idx` ON `refunds` (`booking_id`);--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_fee_carried_to_bookings_id_fk` FOREIGN KEY (`fee_carried_to`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;