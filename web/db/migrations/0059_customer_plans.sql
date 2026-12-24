CREATE TABLE `customer_plans` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`customer_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`plan_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`address_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`category_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`name_en` varchar(80) NOT NULL,
	`name_hi` varchar(80) NOT NULL,
	`visits` tinyint unsigned NOT NULL,
	`months` tinyint unsigned NOT NULL,
	`price_paise` int unsigned NOT NULL,
	`technician_pay_paise` int unsigned NOT NULL,
	`status` enum('pending','active','expired','cancelled') NOT NULL,
	`visits_used` tinyint unsigned NOT NULL DEFAULT 0,
	`starts_on` date,
	`ends_on` date,
	`method` enum('razorpay','upi','cash') NOT NULL,
	`razorpay_order_id` varchar(40) CHARACTER SET ascii COLLATE ascii_bin,
	`razorpay_payment_id` varchar(40) CHARACTER SET ascii COLLATE ascii_bin,
	`reference` varchar(40),
	`sold_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`paid_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `customer_plans_id` PRIMARY KEY(`id`),
	CONSTRAINT `customer_plans_razorpay_payment_id_unique` UNIQUE(`razorpay_payment_id`)
);
--> statement-breakpoint
ALTER TABLE `customer_plans` ADD CONSTRAINT `customer_plans_customer_id_profiles_id_fk` FOREIGN KEY (`customer_id`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `customer_plans` ADD CONSTRAINT `customer_plans_plan_id_plans_id_fk` FOREIGN KEY (`plan_id`) REFERENCES `plans`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `customer_plans` ADD CONSTRAINT `customer_plans_address_id_addresses_id_fk` FOREIGN KEY (`address_id`) REFERENCES `addresses`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `customer_plans` ADD CONSTRAINT `customer_plans_category_id_service_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `service_categories`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `customer_plans` ADD CONSTRAINT `customer_plans_sold_by_profiles_id_fk` FOREIGN KEY (`sold_by`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `customer_plans_customer_idx` ON `customer_plans` (`customer_id`,`status`);--> statement-breakpoint
CREATE INDEX `customer_plans_address_idx` ON `customer_plans` (`address_id`,`category_id`,`status`);--> statement-breakpoint
CREATE INDEX `customer_plans_order_idx` ON `customer_plans` (`razorpay_order_id`);--> statement-breakpoint
INSERT INTO `role_permissions` (`staff_role`, `permission`) VALUES ('super_admin', 'plan.sell'), ('ops_manager', 'plan.sell'), ('ops_agent', 'plan.sell');