-- Chat photos (P9-T12, 06 §19.4): files kind chat_photo + booking_messages.photo_file_id / size.
ALTER TABLE `files` MODIFY COLUMN `kind` enum('avatar','mechanic_doc','booking_photo','cms_media','complaint_photo','chat_photo') NOT NULL;--> statement-breakpoint
ALTER TABLE `booking_messages` ADD `photo_file_id` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `booking_messages` ADD `photo_width` smallint unsigned;--> statement-breakpoint
ALTER TABLE `booking_messages` ADD `photo_height` smallint unsigned;--> statement-breakpoint
ALTER TABLE `booking_messages` ADD CONSTRAINT `booking_messages_photo_uq` UNIQUE(`photo_file_id`);--> statement-breakpoint
ALTER TABLE `booking_messages` ADD CONSTRAINT `booking_messages_photo_file_id_files_id_fk` FOREIGN KEY (`photo_file_id`) REFERENCES `files`(`id`) ON DELETE restrict ON UPDATE no action;