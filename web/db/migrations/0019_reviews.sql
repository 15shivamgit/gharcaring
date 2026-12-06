CREATE TABLE `reviews` (
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`customer_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`mechanic_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`rating` tinyint unsigned NOT NULL,
	`tags` json NOT NULL,
	`comment` varchar(500),
	`is_hidden` boolean NOT NULL DEFAULT false,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `reviews_booking_id` PRIMARY KEY(`booking_id`),
	CONSTRAINT `reviews_rating_range` CHECK(`rating` BETWEEN 1 AND 5)
);
--> statement-breakpoint
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_customer_id_profiles_id_fk` FOREIGN KEY (`customer_id`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `reviews` ADD CONSTRAINT `reviews_mechanic_id_mechanics_id_fk` FOREIGN KEY (`mechanic_id`) REFERENCES `mechanics`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `reviews_mechanic_created_idx` ON `reviews` (`mechanic_id`,`created_at`);