CREATE TABLE `complaint_events` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`complaint_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`actor_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`event` enum('raised','started','note','resolved','reopened') NOT NULL,
	`from_status` enum('open','in_progress','resolved'),
	`to_status` enum('open','in_progress','resolved'),
	`note` varchar(1000),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `complaint_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `complaints` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`raised_by` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`mechanic_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`city` varchar(64),
	`category` enum('quality','behaviour','overcharge','damage','other') NOT NULL,
	`description` varchar(1000) NOT NULL,
	`photo_file_ids` json NOT NULL,
	`status` enum('open','in_progress','resolved') NOT NULL DEFAULT 'open',
	`assignee_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`resolution_note` varchar(1000),
	`resolved_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`resolved_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `complaints_id` PRIMARY KEY(`id`),
	CONSTRAINT `complaints_booking_id_unique` UNIQUE(`booking_id`)
);
--> statement-breakpoint
ALTER TABLE `files` MODIFY COLUMN `kind` enum('avatar','mechanic_doc','booking_photo','cms_media','complaint_photo') NOT NULL;--> statement-breakpoint
ALTER TABLE `complaint_events` ADD CONSTRAINT `complaint_events_complaint_id_complaints_id_fk` FOREIGN KEY (`complaint_id`) REFERENCES `complaints`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `complaint_events` ADD CONSTRAINT `complaint_events_actor_id_profiles_id_fk` FOREIGN KEY (`actor_id`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `complaints` ADD CONSTRAINT `complaints_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `complaints` ADD CONSTRAINT `complaints_raised_by_profiles_id_fk` FOREIGN KEY (`raised_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `complaints` ADD CONSTRAINT `complaints_mechanic_id_profiles_id_fk` FOREIGN KEY (`mechanic_id`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `complaints` ADD CONSTRAINT `complaints_assignee_id_profiles_id_fk` FOREIGN KEY (`assignee_id`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `complaints` ADD CONSTRAINT `complaints_resolved_by_profiles_id_fk` FOREIGN KEY (`resolved_by`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `complaint_events_complaint_idx` ON `complaint_events` (`complaint_id`,`id`);--> statement-breakpoint
CREATE INDEX `complaints_status_created_idx` ON `complaints` (`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `complaints_mechanic_created_idx` ON `complaints` (`mechanic_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `complaints_raised_by_idx` ON `complaints` (`raised_by`);