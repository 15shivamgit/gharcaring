ALTER TABLE `customer_plans` ADD `visit_reminders_sent` tinyint unsigned DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `customer_plans` ADD `end_reminded_at` datetime(3);