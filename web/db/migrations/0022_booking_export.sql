-- AC-T02: bookings CSV export (09 §2 matrix, ADR-033). Same rows as ROLE_PERMISSIONS in lib/auth/permissions.ts.
INSERT INTO `role_permissions` (`staff_role`, `permission`) VALUES ('super_admin', 'booking.export'), ('ops_manager', 'booking.export'), ('finance', 'booking.export');
