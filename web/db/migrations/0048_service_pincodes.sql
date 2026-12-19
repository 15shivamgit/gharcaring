CREATE TABLE `service_pincodes` (
	`pincode` char(6) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`city` varchar(64) NOT NULL,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `service_pincodes_pincode` PRIMARY KEY(`pincode`)
);
