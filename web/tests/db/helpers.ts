import { eq, inArray, like } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { addresses, files, profiles, user, verification } from "@/lib/db/schema";
import type { UserRole } from "@/lib/db/schema/enums";
import type { Actor } from "@/lib/auth/actor";

/** Random valid Indian mobile in E.164 (+91 9XXXXXXXXX). */
export function randomPhone(): string {
  const rest = Array.from({ length: 9 }, () => Math.floor(Math.random() * 10)).join("");
  return `+919${rest}`;
}

/** Inserts a Better Auth user + profile directly (fast setup for data-layer tests). */
export async function createTestUser(role: UserRole | null = null): Promise<Actor & { phone: string }> {
  const db = requireDb();
  const id = uuidv7();
  const phone = randomPhone();
  await db.insert(user).values({
    id,
    name: phone,
    email: `${phone.slice(1)}@test.gharcare.invalid`,
    phoneNumber: phone,
    phoneNumberVerified: true,
  });
  await db.insert(profiles).values({ id, phone, role });
  return { userId: id, role, phone };
}

/** Removes test users: addresses/files → profiles → user (each restricts deleting the next). */
export async function deleteTestUsers(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const db = requireDb();
  await db.update(profiles).set({ avatarFileId: null }).where(inArray(profiles.id, ids));
  await db.delete(files).where(inArray(files.ownerId, ids));
  await db.delete(addresses).where(inArray(addresses.userId, ids));
  await db.delete(profiles).where(inArray(profiles.id, ids));
  await db.delete(user).where(inArray(user.id, ids)); // cascades session + account
}

export async function deleteUserByPhone(phone: string): Promise<void> {
  const db = requireDb();
  const rows = await db.select({ id: user.id }).from(user).where(eq(user.phoneNumber, phone));
  await deleteTestUsers(rows.map((r) => r.id));
  await db.delete(verification).where(like(verification.identifier, `%${phone}`));
}
