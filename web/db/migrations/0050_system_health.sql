CREATE TABLE `cron_runs` (
	`job` varchar(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`last_started_at` datetime(3) NOT NULL,
	`last_finished_at` datetime(3),
	`last_status` enum('running','ok','error') NOT NULL,
	`last_duration_ms` int unsigned,
	`last_error` varchar(100) CHARACTER SET ascii COLLATE ascii_bin,
	CONSTRAINT `cron_runs_job` PRIMARY KEY(`job`)
);
--> statement-breakpoint
CREATE TABLE `integration_counters` (
	`day` date NOT NULL,
	`name` varchar(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`count` int unsigned NOT NULL DEFAULT 0,
	CONSTRAINT `integration_counters_day_name_pk` PRIMARY KEY(`day`,`name`)
);
--> statement-breakpoint
CREATE TABLE `privacy_requests` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`user_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`type` enum('export','delete','correct') NOT NULL,
	`channel` enum('phone','whatsapp','email','in_person','letter') NOT NULL,
	`details` varchar(1000) NOT NULL DEFAULT '',
	`status` enum('open','done','rejected') NOT NULL DEFAULT 'open',
	`due_at` datetime(3) NOT NULL,
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`handled_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`resolution` varchar(1000),
	`completed_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `privacy_requests_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `privacy_requests` ADD CONSTRAINT `privacy_requests_user_id_profiles_id_fk` FOREIGN KEY (`user_id`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `privacy_requests` ADD CONSTRAINT `privacy_requests_created_by_profiles_id_fk` FOREIGN KEY (`created_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `privacy_requests` ADD CONSTRAINT `privacy_requests_handled_by_profiles_id_fk` FOREIGN KEY (`handled_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `privacy_requests_status_due_idx` ON `privacy_requests` (`status`,`due_at`);--> statement-breakpoint
CREATE INDEX `privacy_requests_user_idx` ON `privacy_requests` (`user_id`);