import "server-only";
import { getSession } from "./session";
import { hasPermission, type Permission } from "./permissions";
import type { Actor } from "./actor";

/** What a wrapped action answers when the caller isn't signed in or lacks the permission. */
export type DeniedResult = { ok: false; code: "UNAUTHENTICATED" | "FORBIDDEN"; fields?: never; keys?: never };

/**
 * Every admin server action is `export const x = adminAction(permission, handler)` (AC-T01, 09 §9,
 * pattern from Kratavo's adminRoute). It reads the session (staff role, cities and permissions
 * come fresh from MySQL each request) and refuses without `permission`; the handler gets the actor.
 * The services check again, with the record's city — this is the first gate, not the only one.
 * lib/actions/admin-actions.test.ts fails if an export in lib/actions/admin-*.ts isn't wrapped.
 */
export function adminAction<A extends unknown[], R>(permission: Permission, handler: (actor: Actor, ...args: A) => Promise<R>) {
  return async (...args: A): Promise<R | DeniedResult> => {
    const session = await getSession();
    if (!session) return { ok: false, code: "UNAUTHENTICATED" };
    if (!hasPermission(session.actor, permission)) return { ok: false, code: "FORBIDDEN" };
    return handler(session.actor, ...args);
  };
}
