import "server-only";
import { and, desc, eq, gte, sql } from "drizzle-orm";
import { requireDb, type Tx } from "@/lib/db/client";
import { analyticsEvents, cmsPopups, type CmsPopup } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { popupState, type PopupAudience, type PopupRow } from "@/lib/cms/popups";

/*
 * Popup reads (AC-T22, 09 §7.12). Public pages go through lib/cms/cached.ts (`getPopup`); the admin
 * list needs `cms.edit`. The table is small: read whole.
 */

export const toPopupRow = (r: CmsPopup): PopupRow => ({
  id: r.id,
  audience: r.audience,
  cities: r.cities,
  titleEn: r.titleEn,
  titleHi: r.titleHi,
  bodyEn: r.bodyEn,
  bodyHi: r.bodyHi,
  imageAssetId: r.imageAssetId,
  ctaLabelEn: r.ctaLabelEn,
  ctaLabelHi: r.ctaLabelHi,
  link: r.link,
  trigger: r.trigger,
  startsAt: r.startsAt,
  endsAt: r.endsAt,
  isPublished: r.isPublished,
  updatedAt: r.updatedAt,
});

/** The published popups of one audience (live, scheduled and ended; the caller picks by time). In a transaction, pass it. */
export async function readPopups(audience: PopupAudience, tx?: Tx): Promise<PopupRow[]> {
  const rows = await (tx ?? requireDb())
    .select()
    .from(cmsPopups)
    .where(and(eq(cmsPopups.audience, audience), eq(cmsPopups.isPublished, true)));
  return rows.map(toPopupRow);
}

export type AdminPopup = Omit<PopupRow, "startsAt" | "endsAt" | "updatedAt"> & {
  startsAt: string | null;
  endsAt: string | null;
  updatedAt: string;
  state: ReturnType<typeof popupState>;
  clicks: number;
};

const DAY = 86_400_000;

/** Every popup, newest first, with its state now and its clicks in the last 30 days (`cms.edit`). */
export async function listPopupsForAdmin(actor: Actor, now = new Date()): Promise<AdminPopup[]> {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
  const db = requireDb();
  const popupId = sql<string>`JSON_UNQUOTE(JSON_EXTRACT(${analyticsEvents.props}, '$.popup'))`;
  const [rows, clicks] = await Promise.all([
    db.select().from(cmsPopups).orderBy(desc(cmsPopups.createdAt)),
    db
      .select({ id: popupId, n: sql<number>`COUNT(*)` })
      .from(analyticsEvents)
      .where(and(eq(analyticsEvents.event, "popup_clicked"), gte(analyticsEvents.createdAt, new Date(now.getTime() - 30 * DAY))))
      .groupBy(popupId),
  ]);
  const count = new Map(clicks.map((c) => [c.id, Number(c.n)]));
  return rows.map((r) => ({
    ...toPopupRow(r),
    startsAt: r.startsAt?.toISOString() ?? null,
    endsAt: r.endsAt?.toISOString() ?? null,
    updatedAt: r.updatedAt.toISOString(),
    state: popupState(r, now),
    clicks: count.get(r.id) ?? 0,
  }));
}
