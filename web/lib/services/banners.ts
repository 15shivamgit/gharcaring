import "server-only";
import { eq } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { withTxRetry } from "@/lib/db/retry";
import { cmsBanners, type CmsBanner } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { audienceOf, bannerProblems } from "@/lib/cms/banners";
import { CMS_BANNERS_TAG } from "@/lib/cms/tags";
import { readTokenValues } from "@/lib/data/token-values";
import { bannerInput, uuid } from "@/lib/validation/cms";
import { writeAudit } from "./audit";

/*
 * Banners (AC-T13, 09 §7.3 "How AC-T13 builds it"). Like FAQs: an unpublished banner is the draft
 * (`cms.edit`); publishing, or changing, unpublishing or deleting a published one, needs
 * `cms.publish`. Saves carry the `updatedAt` the editor loaded (CONTENT_CHANGED). Each call
 * answers the cache tag to expire when the live site changed (null otherwise).
 */

const can = (actor: Actor, permission: "cms.edit" | "cms.publish") => {
  if (!hasPermission(actor, permission)) throw new AppError("FORBIDDEN");
};

const content = (r: CmsBanner) => ({
  placement: r.placement,
  messageEn: r.messageEn,
  messageHi: r.messageHi,
  link: r.link,
  style: r.style,
  cities: r.cities,
  startsAt: r.startsAt?.toISOString() ?? null,
  endsAt: r.endsAt?.toISOString() ?? null,
  priority: r.priority,
  isPublished: r.isPublished,
});

export type SavedBanner = { id: string; updatedAt: string; tag: string | null };

/** Creates or updates a banner. Publishing (or a published one) checks it first (CONTENT_INCOMPLETE). */
export async function saveBanner(actor: Actor, input: unknown, { now = new Date() }: { now?: Date } = {}): Promise<SavedBanner> {
  can(actor, "cms.edit");
  const r = bannerInput.safeParse(input);
  if (!r.success) throw new AppError("VALIDATION", `${r.error.issues[0]?.path.join(".")}: ${r.error.issues[0]?.message}`);
  const { id, loaded, ...c } = r.data;
  if (c.isPublished) {
    can(actor, "cms.publish");
    const problems = bannerProblems(c, await readTokenValues(), now);
    if (problems.length) throw new AppError("CONTENT_INCOMPLETE", problems.join(","));
  }
  const values = { ...c, audience: audienceOf(c.placement), updatedBy: actor.userId, updatedAt: now };
  const after = { ...c, startsAt: c.startsAt?.toISOString() ?? null, endsAt: c.endsAt?.toISOString() ?? null };
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      if (!id) {
        const newId = uuidv7();
        await tx.insert(cmsBanners).values({ id: newId, ...values, createdAt: now });
        await writeAudit(tx, actor, { action: "cms.banner_create", targetTable: "cms_banners", targetId: newId, payload: { after } });
        return { id: newId, updatedAt: now.toISOString(), tag: c.isPublished ? CMS_BANNERS_TAG : null };
      }
      const [row] = await tx.select().from(cmsBanners).where(eq(cmsBanners.id, id)).for("update");
      if (!row) throw new AppError("NOT_FOUND");
      if (loaded === null || row.updatedAt.getTime() !== new Date(loaded).getTime()) throw new AppError("CONTENT_CHANGED");
      if (row.isPublished) can(actor, "cms.publish");
      await tx.update(cmsBanners).set(values).where(eq(cmsBanners.id, id));
      await writeAudit(tx, actor, { action: "cms.banner_update", targetTable: "cms_banners", targetId: id, payload: { before: content(row), after } });
      return { id, updatedAt: now.toISOString(), tag: row.isPublished || c.isPublished ? CMS_BANNERS_TAG : null };
    }),
  );
}

export async function deleteBanner(actor: Actor, id: unknown): Promise<{ tag: string | null }> {
  can(actor, "cms.edit");
  if (!uuid.safeParse(id).success) throw new AppError("NOT_FOUND");
  return withTxRetry(() =>
    requireDb().transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(cmsBanners)
        .where(eq(cmsBanners.id, id as string))
        .for("update");
      if (!row) throw new AppError("NOT_FOUND");
      if (row.isPublished) can(actor, "cms.publish");
      await tx.delete(cmsBanners).where(eq(cmsBanners.id, row.id));
      await writeAudit(tx, actor, { action: "cms.banner_delete", targetTable: "cms_banners", targetId: row.id, payload: { before: content(row) } });
      return { tag: row.isPublished ? CMS_BANNERS_TAG : null };
    }),
  );
}
