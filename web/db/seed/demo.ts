import { eq, inArray } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";
import { mechanicSkills, mechanics, profiles, serviceCategories, staffMembers, user } from "@/lib/db/schema";
import type { MechanicStatus, UserRole } from "@/lib/db/schema/enums";
import { uuidv7 } from "@/lib/db/ids";
import { placeholderEmail } from "@/lib/auth/phone";
import { CONSENT_VERSION } from "@/lib/legal/consent";

/*
 * Demo users for development and CI only (`pnpm db:seed --demo`; refused in production).
 * Log in with any of these numbers and the dev test OTP 123456 (guides/01 §4).
 * Run after seedCatalog (mechanic skills point at the seeded services).
 */

type DemoUser = {
  phone: string;
  role: UserRole;
  name: string;
  mechanic?: { status: MechanicStatus; skills: string[]; experienceYears?: number };
};

export const DEMO_USERS: DemoUser[] = [
  { phone: "+919999900001", role: "admin", name: "Demo Admin" },
  { phone: "+919999900002", role: "customer", name: "Ravi Kumar" },
  { phone: "+919999900007", role: "customer", name: "Sita Devi" },
  {
    phone: "+919999900003",
    role: "mechanic",
    name: "Mohan Mistri",
    mechanic: { status: "approved", skills: ["ac-repair", "fridge-repair"], experienceYears: 8 },
  },
  {
    phone: "+919999900004",
    role: "mechanic",
    name: "Sunil Kumar",
    mechanic: {
      status: "approved",
      skills: ["ro-service", "geyser-repair", "induction-repair", "washing-machine-repair"],
      experienceYears: 5,
    },
  },
  {
    phone: "+919999900005",
    role: "mechanic",
    name: "Rakesh Paswan",
    mechanic: { status: "pending_review", skills: ["ac-repair"], experienceYears: 3 },
  },
  { phone: "+919999900006", role: "mechanic", name: "Deepak Yadav", mechanic: { status: "draft", skills: [] } },
];

type SeedDb = MySql2Database<typeof schema>;

/** Inserts the demo users that don't exist yet (by phone). Returns how many were added. */
export async function seedDemoUsers(db: SeedDb): Promise<number> {
  const slugs = [...new Set(DEMO_USERS.flatMap((u) => u.mechanic?.skills ?? []))];
  const categories = slugs.length
    ? await db.select({ id: serviceCategories.id, slug: serviceCategories.slug }).from(serviceCategories).where(inArray(serviceCategories.slug, slugs))
    : [];
  const categoryId = new Map(categories.map((c) => [c.slug, c.id]));
  const missing = slugs.filter((s) => !categoryId.has(s));
  if (missing.length) throw new Error(`Run the catalog seed first (missing: ${missing.join(", ")})`);

  let added = 0;
  let adminId: string | null = null;
  for (const demo of DEMO_USERS) {
    const [existing] = await db.select({ id: user.id }).from(user).where(eq(user.phoneNumber, demo.phone)).limit(1);
    if (demo.role === "admin") adminId = existing?.id ?? null;
    if (existing) continue;

    const id = uuidv7();
    const now = new Date();
    await db.transaction(async (tx) => {
      await tx.insert(user).values({
        id,
        name: demo.phone,
        email: placeholderEmail(demo.phone),
        phoneNumber: demo.phone,
        phoneNumberVerified: true,
      });
      await tx.insert(profiles).values({
        id,
        phone: demo.phone,
        role: demo.role,
        fullName: demo.name,
        consentVersion: CONSENT_VERSION,
        consentAt: now,
      });
      // The demo admin is the owner: every permission, every city (AC-T01).
      if (demo.role === "admin") await tx.insert(staffMembers).values({ userId: id, staffRole: "super_admin", cities: [] });
      if (demo.mechanic) {
        const approved = demo.mechanic.status === "approved";
        await tx.insert(mechanics).values({
          id,
          status: demo.mechanic.status,
          experienceYears: demo.mechanic.experienceYears ?? null,
          baseCity: "Begusarai",
          languages: ["hi"],
          reviewedBy: approved ? adminId : null,
          reviewedAt: approved ? now : null,
          submittedAt: demo.mechanic.status === "draft" ? null : now,
        });
        for (const slug of demo.mechanic.skills) {
          await tx.insert(mechanicSkills).values({ mechanicId: id, categoryId: categoryId.get(slug)! });
        }
      }
    });
    if (demo.role === "admin") adminId = id;
    added++;
  }
  return added;
}
