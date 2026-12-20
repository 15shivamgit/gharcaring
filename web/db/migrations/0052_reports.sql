CREATE TABLE `funnel_daily` (
	`day` date NOT NULL,
	`service` varchar(80) NOT NULL,
	`city` varchar(80) NOT NULL DEFAULT '',
	`source` varchar(80) NOT NULL DEFAULT '',
	`locale` varchar(8) NOT NULL DEFAULT '',
	`viewed` int unsigned NOT NULL,
	`step1` int unsigned NOT NULL,
	`step2` int unsigned NOT NULL,
	`step3` int unsigned NOT NULL,
	`confirmed` int unsigned NOT NULL,
	CONSTRAINT `funnel_daily_pk` PRIMARY KEY(`day`,`service`,`city`,`source`,`locale`)
);
--> statement-breakpoint
CREATE TABLE `report_rollups` (
	`report` varchar(40) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`day` date NOT NULL,
	`refreshed_at` datetime(3) NOT NULL,
	CONSTRAINT `report_rollups_pk` PRIMARY KEY(`report`,`day`)
);
