CREATE TABLE `files` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`owner_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`kind` enum('avatar','mechanic_doc','booking_photo','cms_media') NOT NULL,
	`path` varchar(255) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`mime` varchar(100) NOT NULL,
	`size_bytes` int unsigned NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `files_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `files` ADD CONSTRAINT `files_owner_id_profiles_id_fk` FOREIGN KEY (`owner_id`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `files_owner_kind_idx` ON `files` (`owner_id`,`kind`);--> statement-breakpoint
ALTER TABLE `profiles` ADD CONSTRAINT `profiles_avatar_file_id_files_id_fk` FOREIGN KEY (`avatar_file_id`) REFERENCES `files`(`id`) ON DELETE set null ON UPDATE no action;