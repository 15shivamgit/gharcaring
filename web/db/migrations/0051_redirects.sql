CREATE TABLE `redirects` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`from_path` varchar(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`to_path` varchar(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`status` smallint NOT NULL DEFAULT 301,
	`source` enum('auto','manual','import') NOT NULL,
	`hits` int NOT NULL DEFAULT 0,
	`last_hit_at` datetime(3),
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `redirects_id` PRIMARY KEY(`id`),
	CONSTRAINT `redirects_from_path_unique` UNIQUE(`from_path`)
);
--> statement-breakpoint
ALTER TABLE `redirects` ADD CONSTRAINT `redirects_created_by_profiles_id_fk` FOREIGN KEY (`created_by`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `redirects_to_idx` ON `redirects` (`to_path`);