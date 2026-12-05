ALTER TABLE `mechanics` ADD `submitted_at` datetime(3);--> statement-breakpoint
-- Applications already waiting: their last change was the submit.
UPDATE `mechanics` SET `submitted_at` = `updated_at` WHERE `status` = 'pending_review';
