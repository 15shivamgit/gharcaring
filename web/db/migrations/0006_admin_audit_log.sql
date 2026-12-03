CREATE TABLE `admin_audit_log` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`admin_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`action` varchar(60) NOT NULL,
	`target_table` varchar(60) NOT NULL,
	`target_id` varchar(36),
	`payload` json,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `admin_audit_log_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `admin_audit_log` ADD CONSTRAINT `admin_audit_log_admin_id_profiles_id_fk` FOREIGN KEY (`admin_id`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `admin_audit_log_created_idx` ON `admin_audit_log` (`created_at`);--> statement-breakpoint
CREATE INDEX `admin_audit_log_admin_idx` ON `admin_audit_log` (`admin_id`,`id`);--> statement-breakpoint
CREATE INDEX `admin_audit_log_target_idx` ON `admin_audit_log` (`target_table`,`target_id`);