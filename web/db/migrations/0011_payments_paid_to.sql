-- P3-T10. Rows already there (cash/UPI the mechanic collected) get 'mechanic', the first enum value.
ALTER TABLE `payments` ADD `paid_to` enum('mechanic','company') NOT NULL;
