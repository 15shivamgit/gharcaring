CREATE TABLE `mechanic_skills` (
	`mechanic_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`category_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	CONSTRAINT `mechanic_skills_mechanic_id_category_id_pk` PRIMARY KEY(`mechanic_id`,`category_id`)
);
--> statement-breakpoint
CREATE TABLE `mechanics` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`status` enum('draft','pending_review','approved','rejected','suspended') NOT NULL DEFAULT 'draft',
	`employment_type` enum('in_house','partner') NOT NULL DEFAULT 'partner',
	`store_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`experience_years` tinyint unsigned,
	`bio` text,
	`base_city` varchar(64),
	`service_radius_km` tinyint unsigned NOT NULL DEFAULT 8,
	`languages` json NOT NULL,
	`upi_id` varchar(100),
	`bank_account_name` varchar(120),
	`bank_account_number_last4` char(4) CHARACTER SET ascii COLLATE ascii_bin,
	`bank_ifsc` char(11) CHARACTER SET ascii COLLATE ascii_bin,
	`is_online` boolean NOT NULL DEFAULT false,
	`rating_avg` decimal(2,1) NOT NULL DEFAULT 0,
	`rating_count` int unsigned NOT NULL DEFAULT 0,
	`jobs_completed` int unsigned NOT NULL DEFAULT 0,
	`rejection_reason` text,
	`reviewed_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`reviewed_at` datetime(3),
	`onboarded_by` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`agreement_version` varchar(20),
	`agreement_accepted_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mechanics_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `booking_code_counters` (
	`yymm` char(4) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`last_seq` int unsigned NOT NULL DEFAULT 0,
	CONSTRAINT `booking_code_counters_yymm` PRIMARY KEY(`yymm`)
);
--> statement-breakpoint
CREATE TABLE `booking_events` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`actor_type` enum('customer','mechanic','admin','system') NOT NULL,
	`actor_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`from_status` enum('pending','assigned','on_the_way','arrived','inspecting','estimate_sent','in_repair','completed','cancelled'),
	`to_status` enum('pending','assigned','on_the_way','arrived','inspecting','estimate_sent','in_repair','completed','cancelled'),
	`event` varchar(40) NOT NULL,
	`payload` json,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `booking_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `booking_otps` (
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`otp` char(4) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`attempts` tinyint unsigned NOT NULL DEFAULT 0,
	`verified_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `booking_otps_booking_id` PRIMARY KEY(`booking_id`)
);
--> statement-breakpoint
CREATE TABLE `booking_photos` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`uploaded_by` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`file_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`kind` enum('problem','before','after') NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `booking_photos_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `bookings` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`code` varchar(16) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`customer_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`mechanic_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`category_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`status` enum('pending','assigned','on_the_way','arrived','inspecting','estimate_sent','in_repair','completed','cancelled') NOT NULL DEFAULT 'pending',
	`address_snapshot` json NOT NULL,
	`city` varchar(64) GENERATED ALWAYS AS (JSON_UNQUOTE(JSON_EXTRACT(address_snapshot, '$.city'))) STORED,
	`lat` decimal(9,6),
	`lng` decimal(9,6),
	`scheduled_date` date NOT NULL,
	`time_slot` enum('09_12','12_15','15_18','18_20') NOT NULL,
	`issue_tags` json NOT NULL,
	`issue_note` varchar(500),
	`inspection_fee_paise` int unsigned NOT NULL,
	`approved_estimate_paise` int unsigned,
	`total_due_paise` int unsigned NOT NULL,
	`payment_status` enum('unpaid','paid','refunded','partially_refunded') NOT NULL DEFAULT 'unpaid',
	`cancelled_by` enum('customer','mechanic','admin','system'),
	`cancel_reason` text,
	`cancellation_fee_paise` int unsigned NOT NULL DEFAULT 0,
	`assigned_at` datetime(3),
	`journey_started_at` datetime(3),
	`arrived_at` datetime(3),
	`started_at` datetime(3),
	`completed_at` datetime(3),
	`cancelled_at` datetime(3),
	`dispatch_attempts` tinyint unsigned NOT NULL DEFAULT 0,
	`client_request_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`source` enum('app','phone','whatsapp','walk_in') NOT NULL DEFAULT 'app',
	`created_by` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`parent_booking_id` char(36) CHARACTER SET ascii COLLATE ascii_bin,
	`is_warranty_revisit` boolean NOT NULL DEFAULT false,
	`flags` json NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `bookings_id` PRIMARY KEY(`id`),
	CONSTRAINT `bookings_code_unique` UNIQUE(`code`),
	CONSTRAINT `bookings_customer_request_uq` UNIQUE(`customer_id`,`client_request_id`)
);
--> statement-breakpoint
ALTER TABLE `mechanic_skills` ADD CONSTRAINT `mechanic_skills_mechanic_id_mechanics_id_fk` FOREIGN KEY (`mechanic_id`) REFERENCES `mechanics`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mechanic_skills` ADD CONSTRAINT `mechanic_skills_category_id_service_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `service_categories`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mechanics` ADD CONSTRAINT `mechanics_id_profiles_id_fk` FOREIGN KEY (`id`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mechanics` ADD CONSTRAINT `mechanics_reviewed_by_profiles_id_fk` FOREIGN KEY (`reviewed_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mechanics` ADD CONSTRAINT `mechanics_onboarded_by_profiles_id_fk` FOREIGN KEY (`onboarded_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_events` ADD CONSTRAINT `booking_events_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_otps` ADD CONSTRAINT `booking_otps_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_photos` ADD CONSTRAINT `booking_photos_booking_id_bookings_id_fk` FOREIGN KEY (`booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_photos` ADD CONSTRAINT `booking_photos_uploaded_by_profiles_id_fk` FOREIGN KEY (`uploaded_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `booking_photos` ADD CONSTRAINT `booking_photos_file_id_files_id_fk` FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_customer_id_profiles_id_fk` FOREIGN KEY (`customer_id`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_mechanic_id_mechanics_id_fk` FOREIGN KEY (`mechanic_id`) REFERENCES `mechanics`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_category_id_service_categories_id_fk` FOREIGN KEY (`category_id`) REFERENCES `service_categories`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_created_by_profiles_id_fk` FOREIGN KEY (`created_by`) REFERENCES `profiles`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `bookings` ADD CONSTRAINT `bookings_parent_booking_id_bookings_id_fk` FOREIGN KEY (`parent_booking_id`) REFERENCES `bookings`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `mechanic_skills_category_idx` ON `mechanic_skills` (`category_id`);--> statement-breakpoint
CREATE INDEX `mechanics_status_online_idx` ON `mechanics` (`status`,`is_online`);--> statement-breakpoint
CREATE INDEX `booking_events_booking_idx` ON `booking_events` (`booking_id`,`id`);--> statement-breakpoint
CREATE INDEX `booking_photos_booking_idx` ON `booking_photos` (`booking_id`);--> statement-breakpoint
CREATE INDEX `bookings_customer_created_idx` ON `bookings` (`customer_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `bookings_mechanic_status_idx` ON `bookings` (`mechanic_id`,`status`);--> statement-breakpoint
CREATE INDEX `bookings_status_date_idx` ON `bookings` (`status`,`scheduled_date`);--> statement-breakpoint
CREATE INDEX `bookings_city_status_created_idx` ON `bookings` (`city`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `bookings_lat_lng_idx` ON `bookings` (`lat`,`lng`);