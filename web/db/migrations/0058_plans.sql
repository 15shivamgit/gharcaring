CREATE TABLE `plans` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`name_en` varchar(80) NOT NULL,
	`name_hi` varchar(80) NOT NULL,
	`summary_en` varchar(300) NOT NULL DEFAULT '',
	`summary_hi` varchar(300) NOT NULL DEFAULT '',
	`category_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`visits` tinyint unsigned NOT NULL,
	`months` tinyint unsigned NOT NULL,
	`price_paise` int unsigned NOT NULL,
	`technician_pay_paise` int unsigned NOT NULL,
	`active` boolean NOT NULL DEFAULT false,
	`sort_order` smallint unsigned NOT NULL DEFAULT 0,
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `plans_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `plans` ADD CONSTRAINT `plans_category_id_service_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `service_categories`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `plans` ADD CONSTRAINT `plans_created_by_profiles_id_fk` FOREIGN KEY (`created_by`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `plans_category_idx` ON `plans` (`category_id`);--> statement-breakpoint
INSERT INTO `role_permissions` (`staff_role`, `permission`) VALUES ('super_admin', 'plan.manage'), ('ops_manager', 'plan.manage');