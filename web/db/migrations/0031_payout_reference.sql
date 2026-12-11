ALTER TABLE `mechanic_ledger` ADD `reference` varchar(40) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `mechanic_ledger` ADD `created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin;--> statement-breakpoint
ALTER TABLE `mechanic_ledger` ADD CONSTRAINT `mechanic_ledger_reference_uq` UNIQUE(`mechanic_id`,`reference`);--> statement-breakpoint
ALTER TABLE `mechanic_ledger` ADD CONSTRAINT `mechanic_ledger_created_by_profiles_id_fk` FOREIGN KEY (`created_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;