ALTER TABLE `profiles` MODIFY COLUMN `phone` varchar(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL;--> statement-breakpoint
ALTER TABLE `profiles` ADD `anonymised_at` datetime(3);