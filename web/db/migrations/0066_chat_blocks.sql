-- Block in the chat (P9-T14, 06 §19.6): who blocked whom, one row per customer, technician and side.
CREATE TABLE `chat_blocks` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`customer_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`mechanic_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`blocked_by` enum('customer','technician') NOT NULL,
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `chat_blocks_id` PRIMARY KEY(`id`),
	CONSTRAINT `chat_blocks_pair_uq` UNIQUE(`customer_id`,`mechanic_id`,`blocked_by`)
);
--> statement-breakpoint
ALTER TABLE `chat_blocks` ADD CONSTRAINT `chat_blocks_customer_id_profiles_id_fk` FOREIGN KEY (`customer_id`) REFERENCES `profiles`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_blocks` ADD CONSTRAINT `chat_blocks_mechanic_id_profiles_id_fk` FOREIGN KEY (`mechanic_id`) REFERENCES `profiles`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `chat_blocks` ADD CONSTRAINT `chat_blocks_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `chat_blocks_mechanic_idx` ON `chat_blocks` (`mechanic_id`);