ALTER TABLE `payments` ADD `captured_at` datetime(3);--> statement-breakpoint
-- Cash / UPI rows recorded before P7-T02: received when they were recorded.
UPDATE `payments` SET `captured_at` = `created_at` WHERE `status` = 'captured';
