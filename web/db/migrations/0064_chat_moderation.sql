-- Chat for staff (P9-T13, 06 §19.5): hide, report, erase on booking_messages; permission chat.moderate.
ALTER TABLE `booking_messages` ADD `hidden_at` datetime(3);--> statement-breakpoint
ALTER TABLE `booking_messages` ADD `hidden_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `booking_messages` ADD `hidden_reason` varchar(200);--> statement-breakpoint
ALTER TABLE `booking_messages` ADD `reported_at` datetime(3);--> statement-breakpoint
ALTER TABLE `booking_messages` ADD `report_reason` enum('abusive','pay_outside','spam','other');--> statement-breakpoint
ALTER TABLE `booking_messages` ADD `report_checked_at` datetime(3);--> statement-breakpoint
ALTER TABLE `booking_messages` ADD `report_checked_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `booking_messages` ADD `deleted_at` datetime(3);--> statement-breakpoint
ALTER TABLE `booking_messages` ADD `changed_at` datetime(3);--> statement-breakpoint
ALTER TABLE `booking_messages` ADD CONSTRAINT `booking_messages_hidden_by_profiles_id_fk` FOREIGN KEY (`hidden_by`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_messages` ADD CONSTRAINT `booking_messages_report_checked_by_profiles_id_fk` FOREIGN KEY (`report_checked_by`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `booking_messages_booking_changed_idx` ON `booking_messages` (`booking_id`,`changed_at`);--> statement-breakpoint
CREATE INDEX `booking_messages_reported_idx` ON `booking_messages` (`reported_at`);--> statement-breakpoint
INSERT INTO `role_permissions` (`staff_role`, `permission`) VALUES ('super_admin', 'chat.moderate'), ('ops_manager', 'chat.moderate'), ('ops_agent', 'chat.moderate');
