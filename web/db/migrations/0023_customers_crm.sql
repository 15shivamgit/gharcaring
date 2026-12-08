CREATE TABLE `customer_notes` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`customer_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`author_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`body` varchar(1000) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `customer_notes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `profiles` ADD `tags` json;--> statement-breakpoint
ALTER TABLE `profiles` ADD `is_blocked` boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `profiles` ADD `blocked_reason` varchar(500);--> statement-breakpoint
ALTER TABLE `profiles` ADD `blocked_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `profiles` ADD `blocked_at` datetime(3);--> statement-breakpoint
ALTER TABLE `customer_notes` ADD CONSTRAINT `customer_notes_customer_id_profiles_id_fk` FOREIGN KEY (`customer_id`) REFERENCES `profiles`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `customer_notes` ADD CONSTRAINT `customer_notes_author_id_profiles_id_fk` FOREIGN KEY (`author_id`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `customer_notes_customer_idx` ON `customer_notes` (`customer_id`,`created_at`);--> statement-breakpoint
ALTER TABLE `profiles` ADD CONSTRAINT `profiles_blocked_by_profiles_id_fk` FOREIGN KEY (`blocked_by`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;