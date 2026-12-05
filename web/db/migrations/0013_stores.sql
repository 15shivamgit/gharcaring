-- P3-T15 (ADR-028): stores (service hubs) and the home store of in-house technicians.
CREATE TABLE `stores` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`name` varchar(120) NOT NULL,
	`city` varchar(64) NOT NULL,
	`address` varchar(300) NOT NULL,
	`lat` decimal(9,6),
	`lng` decimal(9,6),
	`phone` varchar(16) CHARACTER SET ascii COLLATE ascii_bin,
	`opening_hours` json NOT NULL,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `stores_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `mechanics` ADD CONSTRAINT `mechanics_store_id_stores_id_fk` FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON DELETE restrict ON UPDATE no action;
