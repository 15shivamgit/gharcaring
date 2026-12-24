ALTER TABLE `sms_messages` ADD `channel` enum('sms','whatsapp') DEFAULT 'sms' NOT NULL;--> statement-breakpoint
ALTER TABLE `sms_messages` ADD `fallback_sms` boolean DEFAULT false NOT NULL;