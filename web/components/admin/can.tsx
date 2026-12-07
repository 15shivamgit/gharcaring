import { getSession } from "@/lib/auth/session";
import { hasPermission, type Permission } from "@/lib/auth/permissions";

/**
 * Shows its children only when the signed-in staff member has `permission` (and, with `city`, works
 * there) — AC-T01, 09 §2. Hiding is for the eye; the action and service check again.
 */
export async function Can({ permission, city, children }: { permission: Permission; city?: string | null; children: React.ReactNode }) {
  const session = await getSession();
  return hasPermission(session?.actor, permission, city) ? <>{children}</> : null;
}
