-- P4-T10: start of the current dispatch cycle; the daily future-dispatch restart may ask earlier mechanics again.
ALTER TABLE `bookings` ADD `dispatch_cycle_at` datetime(3);
