CREATE TABLE `cms_popups` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`audience` enum('visitors','customers') NOT NULL,
	`cities` json NOT NULL,
	`title_en` varchar(60) NOT NULL DEFAULT '',
	`title_hi` varchar(60) NOT NULL DEFAULT '',
	`body_en` varchar(240) NOT NULL DEFAULT '',
	`body_hi` varchar(240) NOT NULL DEFAULT '',
	`image_asset_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`cta_label_en` varchar(30) NOT NULL DEFAULT '',
	`cta_label_hi` varchar(30) NOT NULL DEFAULT '',
	`link` varchar(300),
	`trigger` enum('delay','scroll') NOT NULL DEFAULT 'delay',
	`starts_at` datetime(3),
	`ends_at` datetime(3),
	`is_published` boolean NOT NULL DEFAULT false,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `cms_popups_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `cms_popups` ADD CONSTRAINT `cms_popups_image_asset_id_media_assets_file_id_fk` FOREIGN KEY (`image_asset_id`) REFERENCES `media_assets`(`file_id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cms_popups` ADD CONSTRAINT `cms_popups_updated_by_profiles_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `cms_popups_audience_idx` ON `cms_popups` (`audience`,`is_published`);