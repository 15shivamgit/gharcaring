CREATE TABLE `cms_hero_slides` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`title_en` varchar(80) NOT NULL DEFAULT '',
	`title_hi` varchar(80) NOT NULL DEFAULT '',
	`subtitle_en` varchar(160) NOT NULL DEFAULT '',
	`subtitle_hi` varchar(160) NOT NULL DEFAULT '',
	`cta_label_en` varchar(30) NOT NULL DEFAULT '',
	`cta_label_hi` varchar(30) NOT NULL DEFAULT '',
	`link` varchar(300),
	`desktop_asset_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`mobile_asset_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`sort` int NOT NULL DEFAULT 0,
	`starts_at` datetime(3),
	`ends_at` datetime(3),
	`is_published` boolean NOT NULL DEFAULT false,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `cms_hero_slides_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `cms_hero_slides` ADD CONSTRAINT `cms_hero_slides_desktop_asset_id_media_assets_file_id_fk` FOREIGN KEY (`desktop_asset_id`) REFERENCES `media_assets`(`file_id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cms_hero_slides` ADD CONSTRAINT `cms_hero_slides_mobile_asset_id_media_assets_file_id_fk` FOREIGN KEY (`mobile_asset_id`) REFERENCES `media_assets`(`file_id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cms_hero_slides` ADD CONSTRAINT `cms_hero_slides_updated_by_profiles_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `cms_hero_slides_sort_idx` ON `cms_hero_slides` (`sort`);