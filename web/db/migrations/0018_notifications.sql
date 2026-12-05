CREATE TABLE `notifications` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`user_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`type` varchar(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`title_key` varchar(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`body_key` varchar(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`params` json NOT NULL,
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`read_at` datetime(3),
	`push_status` enum('pending','sent','failed','skipped') NOT NULL DEFAULT 'pending',
	`push_attempts` tinyint unsigned NOT NULL DEFAULT 0,
	`push_tried_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `notifications_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`user_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`endpoint` varchar(1024) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`p256dh` varchar(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`auth` varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`user_agent` varchar(255),
	`app` enum('customer','partner') NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`last_used_at` datetime(3),
	CONSTRAINT `push_subscriptions_id` PRIMARY KEY(`id`),
	CONSTRAINT `push_subscriptions_endpoint_unique` UNIQUE(`endpoint`)
);
--> statement-breakpoint
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_user_id_profiles_id_fk` FOREIGN KEY (`user_id`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `push_subscriptions` ADD CONSTRAINT `push_subscriptions_user_id_profiles_id_fk` FOREIGN KEY (`user_id`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `notifications_user_created_idx` ON `notifications` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `notifications_push_status_created_idx` ON `notifications` (`push_status`,`created_at`);--> statement-breakpoint
CREATE INDEX `push_subscriptions_user_idx` ON `push_subscriptions` (`user_id`,`updated_at`);