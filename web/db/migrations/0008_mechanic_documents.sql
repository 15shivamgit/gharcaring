CREATE TABLE `mechanic_documents` (
	`id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`mechanic_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`doc_type` enum('id_front','id_back','selfie','certificate') NOT NULL,
	`file_id` char(36) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
	`status` enum('pending','accepted','rejected') NOT NULL DEFAULT 'pending',
	`review_note` text,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `mechanic_documents_id` PRIMARY KEY(`id`),
	CONSTRAINT `mechanic_documents_mechanic_type_uq` UNIQUE(`mechanic_id`,`doc_type`)
);
--> statement-breakpoint
ALTER TABLE `mechanics` ADD `id_kind` enum('masked_aadhaar','voter_id','driving_licence','pan');--> statement-breakpoint
ALTER TABLE `mechanic_documents` ADD CONSTRAINT `mechanic_documents_mechanic_id_mechanics_id_fk` FOREIGN KEY (`mechanic_id`) REFERENCES `mechanics`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `mechanic_documents` ADD CONSTRAINT `mechanic_documents_file_id_files_id_fk` FOREIGN KEY (`file_id`) REFERENCES `files`(`id`) ON DELETE restrict ON UPDATE no action;