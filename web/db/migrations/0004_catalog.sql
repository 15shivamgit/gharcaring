CREATE TABLE `app_settings` (
	`key` varchar(100) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`value` json NOT NULL,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `app_settings_key` PRIMARY KEY(`key`)
);
--> statement-breakpoint
CREATE TABLE `service_areas` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`city` varchar(64) NOT NULL,
	`center_lat` decimal(9,6) NOT NULL,
	`center_lng` decimal(9,6) NOT NULL,
	`radius_km` decimal(5,2) NOT NULL,
	`is_active` boolean NOT NULL DEFAULT false,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `service_areas_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `service_categories` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`slug` varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`name_en` varchar(120) NOT NULL,
	`name_hi` varchar(120) NOT NULL,
	`description_en` text NOT NULL,
	`description_hi` text NOT NULL,
	`icon` varchar(120) NOT NULL,
	`inspection_fee_paise` int unsigned NOT NULL,
	`common_issues` json NOT NULL,
	`rate_card` json NOT NULL,
	`is_featured` boolean NOT NULL DEFAULT false,
	`featured_label_en` varchar(60),
	`featured_label_hi` varchar(60),
	`is_active` boolean NOT NULL DEFAULT true,
	`sort_order` int NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `service_categories_id` PRIMARY KEY(`id`),
	CONSTRAINT `service_categories_slug_unique` UNIQUE(`slug`)
);
