import type { UserRole } from "@/lib/db/schema/enums";

/**
 * Who is calling a data/service function. Always built on the server from the session
 * (lib/auth/session.ts), never from client input (03-data-model §4).
 */
export type Actor = {
  userId: string;
  role: UserRole | null;
};

/** Staff check for Phase 1. Becomes `hasPermission(perm, city)` with the admin console (ADR-021). */
export function isAdmin(actor: Actor): boolean {
  return actor.role === "admin";
}
