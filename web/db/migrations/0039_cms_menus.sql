CREATE TABLE `cms_menus` (
	`key` varchar(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`draft` json NOT NULL,
	`published` json,
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`published_at` datetime(3),
	CONSTRAINT `cms_menus_key` PRIMARY KEY(`key`)
);
--> statement-breakpoint
ALTER TABLE `cms_menus` ADD CONSTRAINT `cms_menus_updated_by_profiles_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;