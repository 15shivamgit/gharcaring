CREATE TABLE `cms_faqs` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`category` varchar(20) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`q_en` varchar(200) NOT NULL DEFAULT '',
	`q_hi` varchar(200) NOT NULL DEFAULT '',
	`a_en` varchar(1500) NOT NULL DEFAULT '',
	`a_hi` varchar(1500) NOT NULL DEFAULT '',
	`show_on` json NOT NULL,
	`service_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`sort` int NOT NULL DEFAULT 0,
	`is_published` boolean NOT NULL DEFAULT false,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `cms_faqs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `cms_testimonials` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`name` varchar(60) NOT NULL DEFAULT '',
	`city` varchar(40) CHARACTER SET ascii COLLATE ascii_bin,
	`text_en` varchar(400) NOT NULL DEFAULT '',
	`text_hi` varchar(400) NOT NULL DEFAULT '',
	`rating` tinyint unsigned NOT NULL DEFAULT 5,
	`photo_asset_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`review_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`consent` boolean NOT NULL DEFAULT false,
	`is_published` boolean NOT NULL DEFAULT false,
	`sort` int NOT NULL DEFAULT 0,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `cms_testimonials_id` PRIMARY KEY(`id`),
	CONSTRAINT `cms_testimonials_rating_range` CHECK(`rating` BETWEEN 1 AND 5)
);
--> statement-breakpoint
ALTER TABLE `cms_faqs` ADD CONSTRAINT `cms_faqs_service_id_service_categories_id_fk` FOREIGN KEY (`service_id`) REFERENCES `service_categories`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cms_faqs` ADD CONSTRAINT `cms_faqs_updated_by_profiles_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cms_testimonials` ADD CONSTRAINT `cms_testimonials_photo_asset_id_media_assets_file_id_fk` FOREIGN KEY (`photo_asset_id`) REFERENCES `media_assets`(`file_id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cms_testimonials` ADD CONSTRAINT `cms_testimonials_review_id_reviews_booking_id_fk` FOREIGN KEY (`review_id`) REFERENCES `reviews`(`booking_id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cms_testimonials` ADD CONSTRAINT `cms_testimonials_updated_by_profiles_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `cms_faqs_category_sort_idx` ON `cms_faqs` (`category`,`sort`);--> statement-breakpoint
CREATE INDEX `cms_testimonials_sort_idx` ON `cms_testimonials` (`sort`);