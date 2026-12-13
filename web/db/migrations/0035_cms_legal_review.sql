ALTER TABLE `cms_page_versions` ADD `reviewed_by_name` varchar(120);--> statement-breakpoint
ALTER TABLE `cms_page_versions` ADD `reviewed_on` date;--> statement-breakpoint
ALTER TABLE `cms_page_versions` ADD `reviewed_marked_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `cms_page_versions` ADD CONSTRAINT `cms_page_versions_reviewed_marked_by_profiles_id_fk` FOREIGN KEY (`reviewed_marked_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;