import "server-only";
import { and, desc, eq, isNull } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { withTxRetry } from "@/lib/db/retry";
import { notifications, profiles, rolePermissions, staffMembers } from "@/lib/db/schema";
import { readIntegrationsHealth } from "@/lib/data/admin-health";
import { redItems } from "@/lib/admin/health";
import { queueNotifications } from "./notify";

/*
 * Ops watch (P8-T08, cron every 15 min): reads Integrations health and, when something is red,
 * pushes `ops_alert` to active staff who can open that page (`settings.edit`). The same red list is
 * repeated at most every 6 hours; a different list (something new broke) goes at once. A dead
 * server or database can't alert itself: the uptime monitor on /api/health and /api/health/checks
 * covers that (guides/09).
 */

export const REPEAT_MS = 6 * 60 * 60_000;

export async function watchOps({ now = new Date() }: { now?: Date } = {}): Promise<{ red: string[]; notified: number }> {
  const red = redItems(await readIntegrationsHealth(now));
  if (red.length === 0) return { red, notified: 0 };
  const items = red.join(", ");
  const db = requireDb();
  const [last] = await db
    .select({ params: notifications.params, createdAt: notifications.createdAt })
    .from(notifications)
    .where(eq(notifications.type, "ops_alert"))
    .orderBy(desc(notifications.createdAt))
    .limit(1);
  if (last && last.params?.items === items && now.getTime() - last.createdAt.getTime() < REPEAT_MS) return { red, notified: 0 };

  const staff = await db
    .select({ id: profiles.id })
    .from(profiles)
    .innerJoin(staffMembers, eq(staffMembers.userId, profiles.id))
    .innerJoin(rolePermissions, and(eq(rolePermissions.staffRole, staffMembers.staffRole), eq(rolePermissions.permission, "settings.edit")))
    .where(and(eq(profiles.role, "admin"), isNull(profiles.deletedAt), eq(staffMembers.isActive, true)));
  if (staff.length === 0) return { red, notified: 0 };
  // Inside withTxRetry, so the pushes go once it has committed (afterCommit).
  await withTxRetry(() => db.transaction((tx) => queueNotifications(tx, staff.map((s) => ({ userId: s.id, type: "ops_alert" as const, params: { count: red.length, items } })), now)));
  return { red, notified: staff.length };
}
