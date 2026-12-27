CREATE TABLE `scrap_offers` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`items` json NOT NULL,
	`total_paise` int unsigned NOT NULL,
	`margin_paise` int unsigned NOT NULL,
	`status` enum('pending','accepted','declined') NOT NULL DEFAULT 'pending',
	`note` text,
	`responded_at` datetime(3),
	`paid_method` enum('cash','upi_direct','razorpay'),
	`paid_at` datetime(3),
	`pending_booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin GENERATED ALWAYS AS (IF(status = 'pending', RTRIM(booking_id), NULL)) STORED,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `scrap_offers_id` PRIMARY KEY(`id`),
	CONSTRAINT `scrap_offers_pending_booking_uq` UNIQUE(`pending_booking_id`)
);
--> statement-breakpoint
ALTER TABLE `mechanic_ledger` MODIFY COLUMN `entry_type` enum('job_earning','commission','collected','payout','adjustment','scrap_margin') NOT NULL;--> statement-breakpoint
ALTER TABLE `service_categories` ADD `kind` enum('repair','scrap') DEFAULT 'repair' NOT NULL;--> statement-breakpoint
ALTER TABLE `service_categories` ADD `buy_rates` json DEFAULT ('[]') NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `service_kind` enum('repair','scrap') DEFAULT 'repair' NOT NULL;--> statement-breakpoint
ALTER TABLE `scrap_offers` ADD CONSTRAINT `scrap_offers_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `scrap_offers_booking_created_idx` ON `scrap_offers` (`booking_id`,`created_at`);