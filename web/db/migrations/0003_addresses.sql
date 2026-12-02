CREATE TABLE `addresses` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`user_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`label` varchar(40) NOT NULL,
	`line1` varchar(255) NOT NULL,
	`area` varchar(120) NOT NULL,
	`landmark` varchar(120),
	`city` varchar(64) NOT NULL,
	`pincode` char(6) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`lat` decimal(9,6),
	`lng` decimal(9,6),
	`is_default` boolean NOT NULL DEFAULT false,
	`deleted_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `addresses_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `addresses` ADD CONSTRAINT `addresses_user_id_profiles_id_fk` FOREIGN KEY (`user_id`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `addresses_user_idx` ON `addresses` (`user_id`,`deleted_at`);