CREATE TABLE `coupons` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`code` varchar(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`kind` enum('flat','percent') NOT NULL,
	`value` int unsigned NOT NULL,
	`max_discount_paise` int unsigned,
	`category_ids` json NOT NULL,
	`valid_from` date,
	`valid_until` date,
	`max_uses` int unsigned,
	`first_booking_only` boolean NOT NULL DEFAULT false,
	`owner_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`active` boolean NOT NULL DEFAULT true,
	`note` varchar(200),
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `coupons_id` PRIMARY KEY(`id`),
	CONSTRAINT `coupons_code_unique` UNIQUE(`code`)
);
--> statement-breakpoint
ALTER TABLE `mechanic_ledger` MODIFY COLUMN `entry_type` enum('job_earning','commission','collected','payout','adjustment','scrap_margin','discount_credit') NOT NULL;--> statement-breakpoint
ALTER TABLE `bookings` ADD `coupon_id` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `bookings` ADD `coupon` json;--> statement-breakpoint
ALTER TABLE `bookings` ADD `discount_paise` int unsigned DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `coupons` ADD CONSTRAINT `coupons_owner_id_profiles_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `profiles`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `coupons` ADD CONSTRAINT `coupons_created_by_profiles_id_fk` FOREIGN KEY (`created_by`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `coupons_owner_idx` ON `coupons` (`owner_id`);--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_coupon_id_coupons_id_fk` FOREIGN KEY (`coupon_id`) REFERENCES `coupons`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `bookings_coupon_idx` ON `bookings` (`coupon_id`,`status`);--> statement-breakpoint
INSERT INTO `role_permissions` (`staff_role`, `permission`) VALUES ('super_admin', 'coupon.manage'), ('ops_manager', 'coupon.manage');