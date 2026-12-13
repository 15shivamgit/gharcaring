import "server-only";
import { and, asc, desc, eq, gte, sql } from "drizzle-orm";
import { requireDb } from "@/lib/db/client";
import { analyticsEvents, cmsBanners, mechanics, type CmsBanner } from "@/lib/db/schema";
import { AppError } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { hasPermission } from "@/lib/auth/permissions";
import { bannerState, type BannerPlace, type BannerRow } from "@/lib/cms/banners";
import { cityKeyOf } from "@/lib/catalog/cities";
import { getDefaultAddress } from "./addresses";

/*
 * Banner reads (AC-T13, 09 §7.3). Public pages go through lib/cms/cached.ts (`getBanners`); the
 * admin list and the dashboard counts need `cms.edit`. The table is small: read whole.
 */

const editor = (actor: Actor) => {
  if (!hasPermission(actor, "cms.edit")) throw new AppError("FORBIDDEN");
};

const toRow = (r: CmsBanner): BannerRow => ({
  id: r.id,
  placement: r.placement,
  messageEn: r.messageEn,
  messageHi: r.messageHi,
  link: r.link,
  style: r.style,
  cities: r.cities,
  startsAt: r.startsAt,
  endsAt: r.endsAt,
  priority: r.priority,
  isPublished: r.isPublished,
  updatedAt: r.updatedAt,
});

/** The published banners of one placement (live, scheduled and ended; the caller picks by time). */
export async function readBanners(placement: BannerPlace): Promise<BannerRow[]> {
  const rows = await requireDb()
    .select()
    .from(cmsBanners)
    .where(and(eq(cmsBanners.placement, placement), eq(cmsBanners.isPublished, true)));
  return rows.map(toRow);
}

export type AdminBanner = Omit<BannerRow, "startsAt" | "endsAt" | "updatedAt"> & {
  startsAt: string | null;
  endsAt: string | null;
  updatedAt: string;
  state: ReturnType<typeof bannerState>;
  clicks: number;
};

const DAY = 86_400_000;

/** Every banner with its state now and its clicks in the last 30 days. */
export async function listBannersForAdmin(actor: Actor, now = new Date()): Promise<AdminBanner[]> {
  editor(actor);
  const db = requireDb();
  const bannerId = sql<string>`JSON_UNQUOTE(JSON_EXTRACT(${analyticsEvents.props}, '$.banner'))`;
  const [rows, clicks] = await Promise.all([
    db.select().from(cmsBanners).orderBy(asc(cmsBanners.placement), desc(cmsBanners.priority), desc(cmsBanners.createdAt)),
    db
      .select({ id: bannerId, n: sql<number>`COUNT(*)` })
      .from(analyticsEvents)
      .where(and(eq(analyticsEvents.event, "banner_clicked"), gte(analyticsEvents.createdAt, new Date(now.getTime() - 30 * DAY))))
      .groupBy(bannerId),
  ]);
  const count = new Map(clicks.map((c) => [c.id, Number(c.n)]));
  return rows.map((r) => ({
    ...toRow(r),
    startsAt: r.startsAt?.toISOString() ?? null,
    endsAt: r.endsAt?.toISOString() ?? null,
    updatedAt: r.updatedAt.toISOString(),
    state: bannerState(r, now),
    clicks: count.get(r.id) ?? 0,
  }));
}

/** For the dashboard's content card. */
export async function bannerCounts(actor: Actor, now = new Date()): Promise<{ live: number; scheduled: number }> {
  editor(actor);
  const rows = await requireDb()
    .select({ isPublished: cmsBanners.isPublished, startsAt: cmsBanners.startsAt, endsAt: cmsBanners.endsAt })
    .from(cmsBanners)
    .where(eq(cmsBanners.isPublished, true));
  const states = rows.map((r) => bannerState(r, now));
  return { live: states.filter((s) => s === "live").length, scheduled: states.filter((s) => s === "scheduled").length };
}

/**
 * The city a signed-in person's banners are chosen by: a partner's base city, a customer's default
 * address. A key from the city list, or null (then only all-city banners show).
 */
export async function bannerCityFor(actor: Actor): Promise<string | null> {
  if (actor.role === "mechanic") {
    const [row] = await requireDb().select({ city: mechanics.baseCity }).from(mechanics).where(eq(mechanics.id, actor.userId));
    return cityKeyOf(row?.city);
  }
  return cityKeyOf((await getDefaultAddress(actor))?.city);
}
