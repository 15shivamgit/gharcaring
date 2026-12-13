CREATE TABLE `cms_banners` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`placement` enum('site_top','app_home','partner_home','booking_flow') NOT NULL,
	`message_en` varchar(160) NOT NULL DEFAULT '',
	`message_hi` varchar(160) NOT NULL DEFAULT '',
	`link` varchar(300),
	`style` enum('info','offer','warning') NOT NULL DEFAULT 'info',
	`audience` enum('all','customers','partners') NOT NULL,
	`cities` json NOT NULL,
	`starts_at` datetime(3),
	`ends_at` datetime(3),
	`priority` tinyint unsigned NOT NULL DEFAULT 5,
	`is_published` boolean NOT NULL DEFAULT false,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `cms_banners_id` PRIMARY KEY(`id`),
	CONSTRAINT `cms_banners_priority_range` CHECK(`priority` BETWEEN 1 AND 9)
);
--> statement-breakpoint
ALTER TABLE `cms_banners` ADD CONSTRAINT `cms_banners_updated_by_profiles_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `cms_banners_placement_idx` ON `cms_banners` (`placement`,`is_published`);