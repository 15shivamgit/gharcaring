CREATE TABLE `mechanic_actions` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`mechanic_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`type` enum('warning','pause','unpause','suspend','reinstate') NOT NULL,
	`reason` varchar(500),
	`until` datetime(3),
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`seen_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mechanic_actions_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `mechanics` ADD `dispatch_paused_until` datetime(3);--> statement-breakpoint
ALTER TABLE `mechanic_actions` ADD CONSTRAINT `mechanic_actions_mechanic_id_mechanics_id_fk` FOREIGN KEY (`mechanic_id`) REFERENCES `mechanics`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mechanic_actions` ADD CONSTRAINT `mechanic_actions_created_by_profiles_id_fk` FOREIGN KEY (`created_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `mechanic_actions_mechanic_created_idx` ON `mechanic_actions` (`mechanic_id`,`created_at`);