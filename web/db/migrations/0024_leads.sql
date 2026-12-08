CREATE TABLE `lead_notes` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`lead_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`author_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`body` varchar(1000) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `lead_notes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `leads` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`type` enum('contact','callback','partner_enquiry','area_interest','bulk_amc') NOT NULL,
	`name` varchar(80) NOT NULL,
	`phone` varchar(16) NOT NULL,
	`email` varchar(120),
	`city` varchar(64),
	`message` varchar(1000),
	`service_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`source` enum('contact_page','service_page','booking_help','partner_page','area_check') NOT NULL,
	`utm` json,
	`status` enum('new','contacted','follow_up','converted','closed') NOT NULL DEFAULT 'new',
	`assignee_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`follow_up_at` datetime(3),
	`converted_booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`converted_mechanic_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`closed_reason` varchar(200),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `leads_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `marketing_subscribers` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`user_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`phone` varchar(16),
	`email` varchar(120),
	`channels` json NOT NULL,
	`consent_at` datetime(3) NOT NULL,
	`source` varchar(32) NOT NULL,
	`unsubscribed_at` datetime(3),
	`unsubscribed_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `marketing_subscribers_id` PRIMARY KEY(`id`),
	CONSTRAINT `marketing_subscribers_phone_uq` UNIQUE(`phone`)
);
--> statement-breakpoint
ALTER TABLE `lead_notes` ADD CONSTRAINT `lead_notes_lead_id_leads_id_fk` FOREIGN KEY (`lead_id`) REFERENCES `leads`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `lead_notes` ADD CONSTRAINT `lead_notes_author_id_profiles_id_fk` FOREIGN KEY (`author_id`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `leads` ADD CONSTRAINT `leads_service_id_service_categories_id_fk` FOREIGN KEY (`service_id`) REFERENCES `service_categories`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `leads` ADD CONSTRAINT `leads_assignee_id_profiles_id_fk` FOREIGN KEY (`assignee_id`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `leads` ADD CONSTRAINT `leads_converted_booking_id_bookings_id_fk` FOREIGN KEY (`converted_booking_id`) REFERENCES `bookings`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `leads` ADD CONSTRAINT `leads_converted_mechanic_id_mechanics_id_fk` FOREIGN KEY (`converted_mechanic_id`) REFERENCES `mechanics`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `marketing_subscribers` ADD CONSTRAINT `marketing_subscribers_user_id_profiles_id_fk` FOREIGN KEY (`user_id`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `marketing_subscribers` ADD CONSTRAINT `marketing_subscribers_unsubscribed_by_profiles_id_fk` FOREIGN KEY (`unsubscribed_by`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `lead_notes_lead_idx` ON `lead_notes` (`lead_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `leads_status_idx` ON `leads` (`status`,`follow_up_at`);--> statement-breakpoint
CREATE INDEX `leads_created_idx` ON `leads` (`created_at`);--> statement-breakpoint
CREATE INDEX `leads_phone_idx` ON `leads` (`phone`);--> statement-breakpoint
CREATE INDEX `marketing_subscribers_consent_idx` ON `marketing_subscribers` (`consent_at`);--> statement-breakpoint
-- AC-T23: leads & subscribers permissions (09 §2 matrix). Same rows as ROLE_PERMISSIONS in lib/auth/permissions.ts.
INSERT INTO `role_permissions` (`staff_role`, `permission`) VALUES ('super_admin', 'lead.view'), ('super_admin', 'lead.manage'), ('super_admin', 'subscriber.manage'), ('super_admin', 'subscriber.export'), ('ops_manager', 'lead.view'), ('ops_manager', 'lead.manage'), ('ops_manager', 'subscriber.manage'), ('ops_manager', 'subscriber.export'), ('ops_agent', 'lead.view'), ('ops_agent', 'lead.manage');