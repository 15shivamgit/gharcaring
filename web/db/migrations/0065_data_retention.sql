-- Old data deleted as the privacy policy says (P8-T19): an offer's distance can be erased after 1 year; visit statistics lose the user id.
ALTER TABLE `booking_offers` MODIFY COLUMN `distance_m` int unsigned;--> statement-breakpoint
ALTER TABLE `analytics_events` DROP COLUMN `user_id`;