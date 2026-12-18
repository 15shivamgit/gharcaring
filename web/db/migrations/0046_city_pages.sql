CREATE TABLE `cms_city_service_content` (
	`city` varchar(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`service_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`intro_en` varchar(1000) NOT NULL DEFAULT '',
	`intro_hi` varchar(1000) NOT NULL DEFAULT '',
	`areas` json NOT NULL,
	`seo` json NOT NULL,
	`is_published` boolean NOT NULL DEFAULT false,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `cms_city_service_content_city_service_id_pk` PRIMARY KEY(`city`,`service_id`)
);
--> statement-breakpoint
ALTER TABLE `cms_city_service_content` ADD CONSTRAINT `cms_city_service_content_service_id_service_categories_id_fk` FOREIGN KEY (`service_id`) REFERENCES `service_categories`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cms_city_service_content` ADD CONSTRAINT `cms_city_service_content_updated_by_profiles_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `cms_city_service_content_service_idx` ON `cms_city_service_content` (`service_id`);