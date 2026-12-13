ALTER TABLE `cms_page_versions` ADD `reconsent` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `cms_pages` ADD `scheduled_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `cms_pages` ADD `scheduled_note` varchar(200);--> statement-breakpoint
ALTER TABLE `cms_pages` ADD CONSTRAINT `cms_pages_scheduled_by_profiles_id_fk` FOREIGN KEY (`scheduled_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;