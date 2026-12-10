CREATE TABLE `cms_block_versions` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`block_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`data` json NOT NULL,
	`published_by` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`published_at` datetime(3) NOT NULL,
	`note` varchar(200),
	CONSTRAINT `cms_block_versions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `cms_blocks` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`page` varchar(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`type` varchar(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`draft` json NOT NULL,
	`published` json,
	`status` enum('draft','published','archived') NOT NULL DEFAULT 'draft',
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`published_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `cms_blocks_id` PRIMARY KEY(`id`),
	CONSTRAINT `cms_blocks_page_type_uq` UNIQUE(`page`,`type`)
);
--> statement-breakpoint
CREATE TABLE `cms_page_versions` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`page_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`data` json NOT NULL,
	`published_by` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`published_at` datetime(3) NOT NULL,
	`note` varchar(200),
	CONSTRAINT `cms_page_versions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `cms_pages` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`slug` varchar(80) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`type` enum('legal','info') NOT NULL DEFAULT 'info',
	`draft` json NOT NULL,
	`published` json,
	`status` enum('draft','published','archived') NOT NULL DEFAULT 'draft',
	`publish_at` datetime(3),
	`requires_reconsent` boolean NOT NULL DEFAULT false,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`published_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `cms_pages_id` PRIMARY KEY(`id`),
	CONSTRAINT `cms_pages_slug_unique` UNIQUE(`slug`)
);
--> statement-breakpoint
CREATE TABLE `cms_settings` (
	`key` varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`value` json NOT NULL,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `cms_settings_key` PRIMARY KEY(`key`)
);
--> statement-breakpoint
CREATE TABLE `media_assets` (
	`file_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`name` varchar(120) NOT NULL,
	`width` smallint unsigned NOT NULL,
	`height` smallint unsigned NOT NULL,
	`alt_en` varchar(200) NOT NULL DEFAULT '',
	`alt_hi` varchar(200) NOT NULL DEFAULT '',
	`uploaded_by` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `media_assets_file_id` PRIMARY KEY(`file_id`)
);
--> statement-breakpoint
ALTER TABLE `cms_block_versions` ADD CONSTRAINT `cms_block_versions_block_id_cms_blocks_id_fk` FOREIGN KEY (`block_id`) REFERENCES `cms_blocks`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cms_block_versions` ADD CONSTRAINT `cms_block_versions_published_by_profiles_id_fk` FOREIGN KEY (`published_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cms_blocks` ADD CONSTRAINT `cms_blocks_updated_by_profiles_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cms_page_versions` ADD CONSTRAINT `cms_page_versions_page_id_cms_pages_id_fk` FOREIGN KEY (`page_id`) REFERENCES `cms_pages`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cms_page_versions` ADD CONSTRAINT `cms_page_versions_published_by_profiles_id_fk` FOREIGN KEY (`published_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cms_pages` ADD CONSTRAINT `cms_pages_updated_by_profiles_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cms_settings` ADD CONSTRAINT `cms_settings_updated_by_profiles_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `media_assets` ADD CONSTRAINT `media_assets_file_id_files_id_fk` FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `media_assets` ADD CONSTRAINT `media_assets_uploaded_by_profiles_id_fk` FOREIGN KEY (`uploaded_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `cms_block_versions_block_idx` ON `cms_block_versions` (`block_id`,`published_at`);--> statement-breakpoint
CREATE INDEX `cms_page_versions_page_idx` ON `cms_page_versions` (`page_id`,`published_at`);--> statement-breakpoint
CREATE INDEX `media_assets_created_idx` ON `media_assets` (`created_at`);