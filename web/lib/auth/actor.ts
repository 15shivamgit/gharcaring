import type { StaffRole, UserRole } from "@/lib/db/schema/enums";

/** What a staff member may do and where (AC-T01): read from MySQL by getSession() each request. */
export type StaffAccess = {
  role: StaffRole;
  /** Service-area cities; empty = every city. */
  cities: string[];
  /** Their role's rows in `role_permissions`. */
  permissions: readonly string[];
};

/**
 * Who is calling a data/service function. Always built on the server from the session
 * (lib/auth/session.ts), never from client input (03-data-model §4). `staff` is set only for an
 * admin with an active `staff_members` row; staff checks go through lib/auth/permissions.ts.
 */
export type Actor = {
  userId: string;
  role: UserRole | null;
  staff?: StaffAccess | null;
};
