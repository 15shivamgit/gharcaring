-- In-app chat (P9-T11, 06 §19, ADR-042): booking_messages + booking_chat_reads.
CREATE TABLE `booking_chat_reads` (
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`user_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`last_read_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `booking_chat_reads_booking_id_user_id_pk` PRIMARY KEY(`booking_id`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `booking_messages` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`sender_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`sender_role` enum('customer','technician') NOT NULL,
	`mechanic_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`client_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`body` varchar(1000) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `booking_messages_id` PRIMARY KEY(`id`),
	CONSTRAINT `booking_messages_sender_client_uq` UNIQUE(`sender_id`,`client_id`)
);
--> statement-breakpoint
ALTER TABLE `booking_chat_reads` ADD CONSTRAINT `booking_chat_reads_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_chat_reads` ADD CONSTRAINT `booking_chat_reads_user_id_profiles_id_fk` FOREIGN KEY (`user_id`) REFERENCES `profiles`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_messages` ADD CONSTRAINT `booking_messages_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_messages` ADD CONSTRAINT `booking_messages_sender_id_profiles_id_fk` FOREIGN KEY (`sender_id`) REFERENCES `profiles`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_messages` ADD CONSTRAINT `booking_messages_mechanic_id_profiles_id_fk` FOREIGN KEY (`mechanic_id`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `booking_messages_booking_idx` ON `booking_messages` (`booking_id`,`id`);