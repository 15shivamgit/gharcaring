CREATE TABLE `broadcasts` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`audience` json NOT NULL,
	`audience_key` varchar(255) NOT NULL,
	`channel` enum('push','in_app','sms') NOT NULL DEFAULT 'push',
	`title_en` varchar(60) NOT NULL,
	`title_hi` varchar(60) NOT NULL,
	`body_en` varchar(200) NOT NULL,
	`body_hi` varchar(200) NOT NULL,
	`link` varchar(200),
	`scheduled_at` datetime(3) NOT NULL,
	`status` enum('scheduled','sent','cancelled') NOT NULL DEFAULT 'scheduled',
	`sent_at` datetime(3),
	`recipients_count` int unsigned,
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`cancelled_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `broadcasts_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `message_templates` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`event` varchar(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`channel` enum('push','in_app','sms') NOT NULL DEFAULT 'push',
	`title_en` varchar(80) NOT NULL,
	`title_hi` varchar(80) NOT NULL,
	`body_en` varchar(240) NOT NULL,
	`body_hi` varchar(240) NOT NULL,
	`variables` json NOT NULL,
	`version` smallint unsigned NOT NULL,
	`is_active` boolean NOT NULL DEFAULT false,
	`active_key` varchar(60) GENERATED ALWAYS AS (IF(is_active, CONCAT(event, ':', channel), NULL)) STORED,
	`note` varchar(200),
	`updated_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `message_templates_id` PRIMARY KEY(`id`),
	CONSTRAINT `message_templates_active_uq` UNIQUE(`active_key`),
	CONSTRAINT `message_templates_event_version_uq` UNIQUE(`event`,`channel`,`version`)
);
--> statement-breakpoint
ALTER TABLE `broadcasts` ADD CONSTRAINT `broadcasts_created_by_profiles_id_fk` FOREIGN KEY (`created_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `broadcasts` ADD CONSTRAINT `broadcasts_cancelled_by_profiles_id_fk` FOREIGN KEY (`cancelled_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `message_templates` ADD CONSTRAINT `message_templates_updated_by_profiles_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `broadcasts_status_scheduled_idx` ON `broadcasts` (`status`,`scheduled_at`);--> statement-breakpoint
CREATE INDEX `broadcasts_audience_scheduled_idx` ON `broadcasts` (`audience_key`,`scheduled_at`);