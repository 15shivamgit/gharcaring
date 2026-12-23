CREATE TABLE `referrals` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`referrer_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`referee_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`status` enum('pending','rewarded','capped') NOT NULL DEFAULT 'pending',
	`reward_coupon_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`rewarded_at` datetime(3),
	CONSTRAINT `referrals_id` PRIMARY KEY(`id`),
	CONSTRAINT `referrals_referee_id_unique` UNIQUE(`referee_id`),
	CONSTRAINT `referrals_booking_id_unique` UNIQUE(`booking_id`)
);
--> statement-breakpoint
ALTER TABLE `profiles` ADD `referral_code` varchar(9) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `profiles` ADD CONSTRAINT `profiles_referral_code_unique` UNIQUE(`referral_code`);--> statement-breakpoint
ALTER TABLE `referrals` ADD CONSTRAINT `referrals_referrer_id_profiles_id_fk` FOREIGN KEY (`referrer_id`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `referrals` ADD CONSTRAINT `referrals_referee_id_profiles_id_fk` FOREIGN KEY (`referee_id`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `referrals` ADD CONSTRAINT `referrals_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `referrals` ADD CONSTRAINT `referrals_reward_coupon_id_coupons_id_fk` FOREIGN KEY (`reward_coupon_id`) REFERENCES `coupons`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `referrals_referrer_rewarded_idx` ON `referrals` (`referrer_id`,`rewarded_at`);