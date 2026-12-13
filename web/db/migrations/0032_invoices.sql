CREATE TABLE `invoice_counters` (
	`financial_year` char(7) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`last_seq` int unsigned NOT NULL DEFAULT 0,
	CONSTRAINT `invoice_counters_financial_year` PRIMARY KEY(`financial_year`)
);
--> statement-breakpoint
CREATE TABLE `invoices` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`payment_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`number` varchar(32) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`financial_year` char(7) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`seq` int unsigned NOT NULL,
	`amount_paise` int unsigned NOT NULL,
	`details` json NOT NULL,
	`issued_at` datetime(3) NOT NULL,
	CONSTRAINT `invoices_id` PRIMARY KEY(`id`),
	CONSTRAINT `invoices_booking_id_unique` UNIQUE(`booking_id`),
	CONSTRAINT `invoices_number_unique` UNIQUE(`number`)
);
--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invoices` ADD CONSTRAINT `invoices_payment_id_payments_id_fk` FOREIGN KEY (`payment_id`) REFERENCES `payments`(`id`) ON DELETE restrict ON UPDATE no action;