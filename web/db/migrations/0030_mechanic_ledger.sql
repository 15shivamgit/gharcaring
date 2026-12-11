CREATE TABLE `mechanic_ledger` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`mechanic_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`payment_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`entry_type` enum('job_earning','commission','collected','payout','adjustment') NOT NULL,
	`amount_paise` int NOT NULL,
	`note` varchar(200),
	`created_at` datetime(3) NOT NULL,
	CONSTRAINT `mechanic_ledger_id` PRIMARY KEY(`id`),
	CONSTRAINT `mechanic_ledger_payment_type_uq` UNIQUE(`payment_id`,`entry_type`)
);
--> statement-breakpoint
ALTER TABLE `mechanic_ledger` ADD CONSTRAINT `mechanic_ledger_mechanic_id_mechanics_id_fk` FOREIGN KEY (`mechanic_id`) REFERENCES `mechanics`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mechanic_ledger` ADD CONSTRAINT `mechanic_ledger_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mechanic_ledger` ADD CONSTRAINT `mechanic_ledger_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `mechanic_ledger_mechanic_created_idx` ON `mechanic_ledger` (`mechanic_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `mechanic_ledger_booking_idx` ON `mechanic_ledger` (`booking_id`);