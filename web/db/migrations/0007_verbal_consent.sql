ALTER TABLE `profiles` ADD `verbal_consent_at` datetime(3);--> statement-breakpoint
ALTER TABLE `profiles` ADD `verbal_consent_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `profiles` ADD CONSTRAINT `profiles_verbal_consent_by_profiles_id_fk` FOREIGN KEY (`verbal_consent_by`) REFERENCES `profiles`(`id`) ON DELETE set null ON UPDATE no action;