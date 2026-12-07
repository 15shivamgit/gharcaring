CREATE TABLE `role_permissions` (
	`staff_role` enum('super_admin','ops_manager','ops_agent','field_agent','finance','content_editor') NOT NULL,
	`permission` varchar(40) NOT NULL,
	CONSTRAINT `role_permissions_staff_role_permission_pk` PRIMARY KEY(`staff_role`,`permission`)
);
--> statement-breakpoint
CREATE TABLE `staff_members` (
	`user_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`staff_role` enum('super_admin','ops_manager','ops_agent','field_agent','finance','content_editor') NOT NULL,
	`cities` json NOT NULL,
	`is_active` boolean NOT NULL DEFAULT true,
	`invited_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `staff_members_user_id` PRIMARY KEY(`user_id`)
);
--> statement-breakpoint
ALTER TABLE `staff_members` ADD CONSTRAINT `staff_members_user_id_profiles_id_fk` FOREIGN KEY (`user_id`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `staff_members` ADD CONSTRAINT `staff_members_invited_by_profiles_id_fk` FOREIGN KEY (`invited_by`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `staff_members_role_idx` ON `staff_members` (`staff_role`,`is_active`);--> statement-breakpoint
-- The 09 §2 permission matrix, from lib/auth/permissions.ts ROLE_PERMISSIONS (tests/db/360 checks they match).
INSERT INTO `role_permissions` (`staff_role`, `permission`) VALUES
  ('super_admin','dashboard.view'),
  ('super_admin','booking.view'),
  ('super_admin','booking.create_assisted'),
  ('super_admin','booking.assign'),
  ('super_admin','booking.cancel'),
  ('super_admin','booking.override'),
  ('super_admin','customer.view'),
  ('super_admin','customer.note'),
  ('super_admin','customer.block'),
  ('super_admin','partner.view'),
  ('super_admin','partner.onboard_assisted'),
  ('super_admin','partner.approve'),
  ('super_admin','partner.suspend'),
  ('super_admin','quality.reviews_moderate'),
  ('super_admin','complaint.manage'),
  ('super_admin','catalog.edit'),
  ('super_admin','areas.edit'),
  ('super_admin','payment.view'),
  ('super_admin','payment.refund'),
  ('super_admin','payout.manage');--> statement-breakpoint
INSERT INTO `role_permissions` (`staff_role`, `permission`) VALUES
  ('super_admin','cms.edit'),
  ('super_admin','cms.publish'),
  ('super_admin','comms.templates'),
  ('super_admin','comms.broadcast'),
  ('super_admin','reports.view'),
  ('super_admin','settings.edit'),
  ('super_admin','flags.edit'),
  ('super_admin','staff.manage'),
  ('super_admin','audit.view'),
  ('super_admin','privacy.requests'),
  ('ops_manager','dashboard.view'),
  ('ops_manager','booking.view'),
  ('ops_manager','booking.create_assisted'),
  ('ops_manager','booking.assign'),
  ('ops_manager','booking.cancel'),
  ('ops_manager','booking.override'),
  ('ops_manager','customer.view'),
  ('ops_manager','customer.note'),
  ('ops_manager','customer.block'),
  ('ops_manager','partner.view');--> statement-breakpoint
INSERT INTO `role_permissions` (`staff_role`, `permission`) VALUES
  ('ops_manager','partner.onboard_assisted'),
  ('ops_manager','partner.approve'),
  ('ops_manager','partner.suspend'),
  ('ops_manager','quality.reviews_moderate'),
  ('ops_manager','complaint.manage'),
  ('ops_manager','catalog.edit'),
  ('ops_manager','areas.edit'),
  ('ops_manager','payment.view'),
  ('ops_manager','comms.templates'),
  ('ops_manager','comms.broadcast'),
  ('ops_manager','reports.view'),
  ('ops_manager','audit.view'),
  ('ops_agent','dashboard.view'),
  ('ops_agent','booking.view'),
  ('ops_agent','booking.create_assisted'),
  ('ops_agent','booking.assign'),
  ('ops_agent','booking.cancel'),
  ('ops_agent','customer.view'),
  ('ops_agent','customer.note'),
  ('ops_agent','partner.view');--> statement-breakpoint
INSERT INTO `role_permissions` (`staff_role`, `permission`) VALUES
  ('ops_agent','quality.reviews_moderate'),
  ('ops_agent','complaint.manage'),
  ('ops_agent','reports.view'),
  ('field_agent','dashboard.view'),
  ('field_agent','partner.view'),
  ('field_agent','partner.onboard_assisted'),
  ('finance','dashboard.view'),
  ('finance','booking.view'),
  ('finance','customer.view'),
  ('finance','partner.view'),
  ('finance','payment.view'),
  ('finance','payment.refund'),
  ('finance','payout.manage'),
  ('finance','reports.view'),
  ('content_editor','dashboard.view'),
  ('content_editor','cms.edit'),
  ('content_editor','cms.publish'),
  ('content_editor','comms.templates'),
  ('content_editor','reports.view');
--> statement-breakpoint
-- Every admin so far becomes a super_admin for all cities (AC-T01).
INSERT INTO `staff_members` (`user_id`, `staff_role`, `cities`) SELECT `id`, 'super_admin', JSON_ARRAY() FROM `profiles` WHERE `role` = 'admin';
