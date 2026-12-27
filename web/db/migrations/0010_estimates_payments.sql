CREATE TABLE `estimates` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`items` json NOT NULL,
	`total_paise` int unsigned NOT NULL,
	`status` enum('pending','approved','rejected') NOT NULL DEFAULT 'pending',
	`note` text,
	`responded_at` datetime(3),
	`pending_booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS (IF(status = 'pending', RTRIM(booking_id), NULL)) STORED,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `estimates_id` PRIMARY KEY(`id`),
	CONSTRAINT `estimates_pending_booking_uq` UNIQUE(`pending_booking_id`)
);
--> statement-breakpoint
CREATE TABLE `payments` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`amount_paise` int unsigned NOT NULL,
	`method` enum('cash','upi_direct','razorpay') NOT NULL,
	`status` enum('created','captured','failed','refunded') NOT NULL,
	`collected_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`razorpay_order_id` varchar(40) CHARACTER SET ascii COLLATE ascii_bin,
	`razorpay_payment_id` varchar(40) CHARACTER SET ascii COLLATE ascii_bin,
	`raw` json,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `payments_id` PRIMARY KEY(`id`),
	CONSTRAINT `payments_razorpay_payment_id_unique` UNIQUE(`razorpay_payment_id`)
);
--> statement-breakpoint
ALTER TABLE `estimates` ADD CONSTRAINT `estimates_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `payments` ADD CONSTRAINT `payments_collected_by_profiles_id_fk` FOREIGN KEY (`collected_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `estimates_booking_created_idx` ON `estimates` (`booking_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `payments_booking_idx` ON `payments` (`booking_id`);