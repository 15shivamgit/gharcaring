import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { and, eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { adminAuditLog, bookings, cmsFaqs, cmsTestimonials, reviews } from "@/lib/db/schema";
import { listFaqsForAdmin, listLinkableReviews, listTestimonialsForAdmin, readFaqs, readTestimonials } from "@/lib/data/cms-lists";
import { mediaUsage } from "@/lib/data/cms";
import { getActiveCategoryBySlug } from "@/lib/data/catalog";
import { createAddress } from "@/lib/data/addresses";
import { createBooking } from "@/lib/services/bookings";
import { adoptBuiltinFaqs, deleteFaq, deleteTestimonial, moveFaq, moveTestimonial, saveFaq, saveTestimonial } from "@/lib/services/cms-lists";
import { deleteMedia, uploadMedia } from "@/lib/services/media";
import { addDays } from "@/lib/bookings/slots";
import { todayIST } from "@/lib/utils/dates";
import { builtinFaqs } from "@/lib/cms/faqs";
import { loadMessages } from "@/lib/i18n/messages";
import { AppError, type ErrorCode } from "@/lib/errors";
import type { Actor } from "@/lib/auth/actor";
import { seedCatalog } from "@/db/seed/catalog";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// AC-T12 (09 §7.3 "How AC-T12 builds it"): FAQs and testimonials. An unpublished row is the draft
// (cms.edit); a live row needs cms.publish to change, move or delete; publishing checks the content
// (CONTENT_INCOMPLETE); the optimistic lock; built-in FAQs until "Start editing these"; testimonials
// linked to a visible 4–5★ review take its rating; a testimonial photo is a media use.

const cache = vi.hoisted(() => ({ cacheLife: vi.fn(), cacheTag: vi.fn() }));
const preview = vi.hoisted(() => ({ on: false }));
vi.mock("next/cache", () => cache);
vi.mock("next/headers", () => ({ draftMode: async () => ({ isEnabled: preview.on }) }));
const { getFaqs, getTestimonials } = await import("@/lib/cms/cached");

const db = requireDb();
const users: string[] = [];
const RAND = Math.random().toString(36).slice(2, 8);

let editor: Actor; // content editor: cms.edit + cms.publish
let drafter: Actor; // the same, without cms.publish
let agent: Actor; // ops agent: no CMS permissions
let acId: string;
let mechanicId: string;

// Both tables are global: keep the rows that were there and put them back afterwards.
let savedFaqs: (typeof cmsFaqs.$inferSelect)[] = [];
let savedTestimonials: (typeof cmsTestimonials.$inferSelect)[] = [];

async function expectCode(work: Promise<unknown>, code: ErrorCode, detail?: string) {
  const error = await work.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
  if (detail !== undefined) expect((error as AppError).message).toBe(detail);
}

const faq = (extra: Record<string, unknown> = {}) => ({
  category: "booking",
  qEn: `How fast ${RAND}?`,
  qHi: `कितनी जल्दी ${RAND}?`,
  aEn: "Within **{{warranty_days}}** days.",
  aHi: "**{{warranty_days}}** दिन में।",
  showOn: ["faq"],
  serviceId: null,
  isPublished: false,
  loaded: null,
  ...extra,
});

const testimonial = (extra: Record<string, unknown> = {}) => ({
  name: `Ravi ${RAND}`,
  city: "begusarai",
  textEn: "Quick and polite.",
  textHi: "जल्दी और विनम्र।",
  rating: 5,
  photoAssetId: null,
  reviewId: null,
  consent: true,
  isPublished: false,
  loaded: null,
  ...extra,
});

const auditOf = (action: string, targetId: string) =>
  db
    .select()
    .from(adminAuditLog)
    .where(and(eq(adminAuditLog.action, action), eq(adminAuditLog.targetId, targetId)));

/** A booking by a new customer with a review straight in MySQL. */
async function reviewed(rating: number, { comment = "Fixed my AC in an hour.", hidden = false }: { comment?: string | null; hidden?: boolean } = {}) {
  const c = await createTestUser("customer");
  users.push(c.userId);
  const address = await createAddress(c, { label: "Home", line1: "Ward 9, Near Hanuman Mandir", area: "Bakhri", city: "Begusarai", pincode: "851111" });
  const { id } = await createBooking(c, { categoryId: acId, addressId: address.id, scheduledDate: addDays(todayIST(), 1), timeSlot: "09_12", issueTags: ["Not cooling"] });
  await db.update(bookings).set({ status: "completed", completedAt: new Date(), mechanicId }).where(eq(bookings.id, id));
  await db.insert(reviews).values({ bookingId: id, customerId: c.userId, mechanicId, rating, tags: [], comment, isHidden: hidden });
  return id;
}

/** A WebP (VP8X header) of the given size: enough for the upload's type and size checks. */
function webp(width: number, height: number): Uint8Array {
  const w = width - 1;
  const h = height - 1;
  return Uint8Array.from([
    ...[..."RIFF"].map((c) => c.charCodeAt(0)),
    0, 0, 0, 0,
    ...[..."WEBPVP8X"].map((c) => c.charCodeAt(0)),
    10, 0, 0, 0,
    0, 0, 0, 0,
    w & 0xff, (w >> 8) & 0xff, (w >> 16) & 0xff,
    h & 0xff, (h >> 8) & 0xff, (h >> 16) & 0xff,
  ]);
}

beforeAll(async () => {
  await seedCatalog(db);
  acId = (await getActiveCategoryBySlug("ac-repair"))!.id;
  editor = await createTestStaff("content_editor");
  agent = await createTestStaff("ops_agent", ["Begusarai"]);
  const tech = await createTestMechanic("approved", [acId]);
  mechanicId = tech.userId;
  users.push(editor.userId, agent.userId, mechanicId);
  drafter = { ...editor, staff: { ...editor.staff!, permissions: editor.staff!.permissions.filter((p) => p !== "cms.publish") } };
  savedFaqs = await db.select().from(cmsFaqs);
  savedTestimonials = await db.select().from(cmsTestimonials);
  await db.delete(cmsFaqs);
  await db.delete(cmsTestimonials);
});

afterAll(async () => {
  await db.delete(cmsFaqs);
  await db.delete(cmsTestimonials);
  if (savedFaqs.length) await db.insert(cmsFaqs).values(savedFaqs);
  if (savedTestimonials.length) await db.insert(cmsTestimonials).values(savedTestimonials);
  await deleteTestUsers(users);
  await closeDb();
});

describe("FAQs", () => {
  it("built-in questions while the table is empty; Start editing these copies them as published rows", async () => {
    expect(await readFaqs()).toEqual([]);
    const [en, hi] = await Promise.all([loadMessages("en"), loadMessages("hi")]);
    const builtin = builtinFaqs(en, hi);
    const before = await getFaqs("faq", "en");
    expect(before.map((f) => f.id)).toEqual(builtin.map((f) => f.id));
    expect(before.every((f) => !f.a.includes("{{"))).toBe(true);

    await expectCode(adoptBuiltinFaqs(drafter), "FORBIDDEN");
    const adopted = await adoptBuiltinFaqs(editor);
    expect(adopted).toEqual({ count: builtin.length, tag: "cms:faqs" });
    const rows = await readFaqs();
    expect(rows).toHaveLength(builtin.length);
    expect(rows.every((r) => r.isPublished)).toBe(true);
    // Same questions, same places: visitors see no change.
    const after = await getFaqs("faq", "en");
    expect(after.map((f) => f.q)).toEqual(before.map((f) => f.q));
    // Other runs (e.g. the e2e) adopt too: count this editor's.
    expect((await auditOf("cms.faq_adopt", "builtin")).filter((a) => a.adminId === editor.userId)).toHaveLength(1);
    // Only while empty.
    await expectCode(adoptBuiltinFaqs(editor), "CONTENT_CHANGED");
    await db.delete(cmsFaqs);
  });

  it("a draft needs only cms.edit; publishing checks the content and needs cms.publish", async () => {
    await expectCode(saveFaq(agent, faq()), "FORBIDDEN");
    const draft = await saveFaq(drafter, faq({ qHi: "", showOn: [] }));
    expect(draft.tag).toBeNull();
    // Drafts stay off the site (outside Draft Mode).
    expect((await getFaqs("faq", "en")).some((f) => f.id === draft.id)).toBe(false);
    expect(await getFaqs("faq", "en")).toEqual([]); // a row exists, so no built-in questions either
    // In Draft Mode it shows where it is placed.
    const placed = await saveFaq(drafter, faq({ id: draft.id, loaded: draft.updatedAt, qHi: "", showOn: ["faq"] }));
    preview.on = true;
    expect((await getFaqs("faq", "en")).map((f) => f.id)).toEqual([draft.id]);
    preview.on = false;
    draft.updatedAt = placed.updatedAt;

    await expectCode(saveFaq(drafter, faq({ id: draft.id, loaded: draft.updatedAt, isPublished: true })), "FORBIDDEN");
    await expectCode(saveFaq(editor, faq({ id: draft.id, loaded: draft.updatedAt, qHi: "", showOn: [], isPublished: true })), "CONTENT_INCOMPLETE", "qHi,showOn");
    await expectCode(saveFaq(editor, faq({ id: draft.id, loaded: draft.updatedAt, aEn: "{{nope}} [OWNER: fill]", isPublished: true })), "CONTENT_INCOMPLETE", "tokensEn,placeholdersEn");

    const live = await saveFaq(editor, faq({ id: draft.id, loaded: draft.updatedAt, showOn: ["faq", "home"], isPublished: true }));
    expect(live.tag).toBe("cms:faqs");
    const shown = await getFaqs("home", "hi");
    expect(shown).toHaveLength(1);
    expect(shown[0]!.q).toBe(`कितनी जल्दी ${RAND}?`);
    expect(shown[0]!.a).toMatch(/^\*\*\d+\*\* दिन में।$/);
    expect(shown[0]!.text).toMatch(/^\d+ दिन में।$/);

    // Stale copy: CONTENT_CHANGED.
    await expectCode(saveFaq(editor, faq({ id: draft.id, loaded: draft.updatedAt, isPublished: true })), "CONTENT_CHANGED");
    await expectCode(saveFaq(editor, faq({ id: draft.id, loaded: null, isPublished: true })), "CONTENT_CHANGED");
    // A live row: cms.edit alone can't change, unpublish or delete it.
    await expectCode(saveFaq(drafter, faq({ id: draft.id, loaded: live.updatedAt })), "FORBIDDEN");
    await expectCode(deleteFaq(drafter, draft.id), "FORBIDDEN");
    const off = await saveFaq(editor, faq({ id: draft.id, loaded: live.updatedAt }));
    expect(off.tag).toBe("cms:faqs");
    expect(await getFaqs("faq", "en")).toEqual([]);
    // Draft again: a drafter edits and deletes it, the site doesn't change.
    const edited = await saveFaq(drafter, faq({ id: draft.id, loaded: off.updatedAt, qEn: "Edited?" }));
    expect(edited.tag).toBeNull();
    expect(await deleteFaq(drafter, draft.id)).toEqual({ tag: null });

    const audit = await auditOf("cms.faq_update", draft.id);
    expect(audit.length).toBe(4);
    const first = audit.find((a) => (a.payload as { after: { isPublished: boolean } }).after.isPublished)!;
    expect(first.payload).toMatchObject({ before: { isPublished: false, qHi: "" }, after: { isPublished: true, showOn: ["faq", "home"] } });
    expect(await auditOf("cms.faq_create", draft.id)).toHaveLength(1);
    expect(await auditOf("cms.faq_delete", draft.id)).toHaveLength(1);
  });

  it("service FAQs: only on that service's page; an unknown service is refused", async () => {
    await expectCode(saveFaq(editor, faq({ serviceId: "0193a5b2-7c1d-7e00-8000-000000000001" })), "VALIDATION", "serviceId");
    const forAc = await saveFaq(editor, faq({ qEn: `AC only ${RAND}?`, showOn: ["service"], serviceId: acId, isPublished: true }));
    const forAll = await saveFaq(editor, faq({ qEn: `All services ${RAND}?`, showOn: ["service"], isPublished: true }));
    expect((await getFaqs("service", "en", acId)).map((f) => f.id)).toEqual([forAc.id, forAll.id]);
    expect((await getFaqs("service", "en", "0193a5b2-7c1d-7e00-8000-000000000002")).map((f) => f.id)).toEqual([forAll.id]);
    expect(await getFaqs("faq", "en")).toEqual([]);
    await deleteFaq(editor, forAc.id);
    await deleteFaq(editor, forAll.id);
  });

  it("move: within its category, renumbered; past a live row needs cms.publish; at the end nothing changes", async () => {
    const a = await saveFaq(editor, faq({ qEn: "A?" }));
    const b = await saveFaq(editor, faq({ qEn: "B?", isPublished: true }));
    const c = await saveFaq(editor, faq({ qEn: "C?" }));
    const other = await saveFaq(editor, faq({ qEn: "Fee?", category: "fees" }));
    const order = async () => (await listFaqsForAdmin(editor)).filter((f) => f.category === "booking").map((f) => f.qEn);
    expect(await order()).toEqual(["A?", "B?", "C?"]);

    await expectCode(moveFaq(drafter, { id: a.id, direction: "down" }), "FORBIDDEN");
    expect(await moveFaq(editor, { id: a.id, direction: "down" })).toEqual({ tag: "cms:faqs" });
    expect(await order()).toEqual(["B?", "A?", "C?"]);
    // Two drafts: cms.edit is enough and the site doesn't change.
    expect(await moveFaq(drafter, { id: c.id, direction: "up" })).toEqual({ tag: null });
    expect(await order()).toEqual(["B?", "C?", "A?"]);
    // First in its list / only one in its category: nothing to swap with.
    expect(await moveFaq(editor, { id: b.id, direction: "up" })).toEqual({ tag: null });
    expect(await moveFaq(editor, { id: other.id, direction: "down" })).toEqual({ tag: null });
    expect((await readFaqs()).filter((f) => f.category === "booking").map((f) => f.sort)).toEqual([0, 1, 2]);
    expect(await auditOf("cms.faq_move", a.id)).toHaveLength(1);

    // Changing the category puts it at the end of the new one.
    const moved = await saveFaq(editor, faq({ id: a.id, loaded: (await listFaqsForAdmin(editor)).find((f) => f.id === a.id)!.updatedAt, qEn: "A?", category: "fees" }));
    expect((await readFaqs()).filter((f) => f.category === "fees").map((f) => f.id)).toEqual([other.id, moved.id]);

    await expectCode(moveFaq(editor, { id: "0193a5b2-7c1d-7e00-8000-000000000001", direction: "up" }), "NOT_FOUND");
    await expectCode(moveFaq(editor, { id: a.id, direction: "left" }), "VALIDATION");
    await expectCode(deleteFaq(editor, "nope"), "NOT_FOUND");
    await expectCode(deleteFaq(editor, "0193a5b2-7c1d-7e00-8000-000000000001"), "NOT_FOUND");
    await expectCode(saveFaq(editor, faq({ id: "0193a5b2-7c1d-7e00-8000-000000000001", loaded: new Date().toISOString() })), "NOT_FOUND");
    await expectCode(listFaqsForAdmin(agent), "FORBIDDEN");
    await db.delete(cmsFaqs);
  });
});

describe("testimonials", () => {
  it("draft → publish needs name, both texts and consent; only published ones show (Draft Mode: all)", async () => {
    await expectCode(saveTestimonial(agent, testimonial()), "FORBIDDEN");
    const draft = await saveTestimonial(drafter, testimonial({ consent: false, textHi: "" }));
    expect(draft.tag).toBeNull();
    expect(await readTestimonials()).toEqual([]);
    expect((await readTestimonials({ drafts: true })).map((t) => t.id)).toEqual([draft.id]);
    expect(await getTestimonials("en")).toEqual([]);

    await expectCode(saveTestimonial(drafter, testimonial({ id: draft.id, loaded: draft.updatedAt, isPublished: true })), "FORBIDDEN");
    await expectCode(saveTestimonial(editor, testimonial({ id: draft.id, loaded: draft.updatedAt, consent: false, textHi: "", isPublished: true })), "CONTENT_INCOMPLETE", "textHi,consent");
    const live = await saveTestimonial(editor, testimonial({ id: draft.id, loaded: draft.updatedAt, rating: 4, isPublished: true }));
    expect(live.tag).toBe("cms:testimonials");
    expect(await getTestimonials("hi")).toEqual([{ id: draft.id, name: `Ravi ${RAND}`, city: "बेगूसराय", text: "जल्दी और विनम्र।", rating: 4, photo: null }]);

    await expectCode(saveTestimonial(editor, testimonial({ id: draft.id, loaded: draft.updatedAt, isPublished: true })), "CONTENT_CHANGED");
    await expectCode(saveTestimonial(drafter, testimonial({ id: draft.id, loaded: live.updatedAt, isPublished: false })), "FORBIDDEN");
    await expectCode(deleteTestimonial(drafter, draft.id), "FORBIDDEN");
    // Consent withdrawn: delete it.
    expect(await deleteTestimonial(editor, draft.id)).toEqual({ tag: "cms:testimonials" });
    expect(await getTestimonials("en")).toEqual([]);
    expect(await auditOf("cms.testimonial_update", draft.id)).toHaveLength(1);
    const [deleted] = await auditOf("cms.testimonial_delete", draft.id);
    expect(deleted!.payload).toMatchObject({ before: { consent: true, isPublished: true, rating: 4 } });
    await expectCode(deleteTestimonial(editor, draft.id), "NOT_FOUND");
    await expectCode(deleteTestimonial(editor, "nope"), "NOT_FOUND");
    await expectCode(saveTestimonial(editor, testimonial({ id: draft.id, loaded: live.updatedAt })), "NOT_FOUND");
    await expectCode(listTestimonialsForAdmin(agent), "FORBIDDEN");
  });

  it("from a review: only visible 4–5★ with a comment, no customer data; the review gives the rating", async () => {
    const good = await reviewed(5, { comment: `Great work ${RAND}` });
    const four = await reviewed(4, { comment: `Good ${RAND}` });
    const low = await reviewed(3, { comment: `Meh ${RAND}` });
    const hidden = await reviewed(5, { comment: `Hidden ${RAND}`, hidden: true });
    const silent = await reviewed(5, { comment: null });
    const blank = await reviewed(5, { comment: "   " });

    const linkable = await listLinkableReviews(editor);
    const ids = linkable.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining([good, four]));
    for (const id of [low, hidden, silent, blank]) expect(ids).not.toContain(id);
    const item = linkable.find((r) => r.id === good)!;
    expect(item).toEqual({ id: good, rating: 5, comment: `Great work ${RAND}`, serviceEn: expect.any(String), serviceHi: expect.any(String), city: "begusarai", at: expect.any(String) });
    expect(Object.keys(item)).not.toContain("customerId");
    await expectCode(listLinkableReviews(agent), "FORBIDDEN");

    await expectCode(saveTestimonial(editor, testimonial({ reviewId: low })), "VALIDATION", "reviewId");
    await expectCode(saveTestimonial(editor, testimonial({ reviewId: hidden })), "VALIDATION", "reviewId");
    await expectCode(saveTestimonial(editor, testimonial({ reviewId: "0193a5b2-7c1d-7e00-8000-000000000001" })), "VALIDATION", "reviewId");
    const linked = await saveTestimonial(editor, testimonial({ reviewId: four, rating: 5, isPublished: true }));
    const [row] = await db.select().from(cmsTestimonials).where(eq(cmsTestimonials.id, linked.id));
    expect(row).toMatchObject({ reviewId: four, rating: 4 });
    await deleteTestimonial(editor, linked.id);
  });

  it("move renumbers; a photo must be in the library and counts as a use (MEDIA_IN_USE)", async () => {
    await expectCode(saveTestimonial(editor, testimonial({ photoAssetId: "0193a5b2-7c1d-7e00-8000-000000000001" })), "VALIDATION", "photoAssetId");
    const photo = await uploadMedia(editor, webp(400, 400), `Ravi ${RAND}.webp`);
    const a = await saveTestimonial(editor, testimonial({ name: "A", photoAssetId: photo.id }));
    const b = await saveTestimonial(editor, testimonial({ name: "B" }));
    expect((await mediaUsage([photo.id])).get(photo.id)).toEqual([{ kind: "testimonial", name: "A", live: false }]);
    await expectCode(deleteMedia(editor, photo.id), "MEDIA_IN_USE");

    expect(await moveTestimonial(drafter, { id: b.id, direction: "up" })).toEqual({ tag: null });
    expect((await listTestimonialsForAdmin(editor)).map((t) => t.name)).toEqual(["B", "A"]);
    expect(await moveTestimonial(editor, { id: b.id, direction: "up" })).toEqual({ tag: null });
    expect(await auditOf("cms.testimonial_move", b.id)).toHaveLength(1);

    const pub = await saveTestimonial(editor, testimonial({ id: a.id, loaded: (await listTestimonialsForAdmin(editor)).find((t) => t.id === a.id)!.updatedAt, name: "A", photoAssetId: photo.id, isPublished: true }));
    expect((await mediaUsage([photo.id])).get(photo.id)).toEqual([{ kind: "testimonial", name: "A", live: true }]);
    const [shown] = await getTestimonials("en");
    expect(shown).toMatchObject({ id: pub.id, photo: { id: photo.id, width: 400, height: 400 } });
    await expectCode(moveTestimonial(drafter, { id: a.id, direction: "up" }), "FORBIDDEN");
    expect(await moveTestimonial(editor, { id: a.id, direction: "up" })).toEqual({ tag: "cms:testimonials" });
    expect((await readTestimonials({ drafts: true })).map((t) => [t.name, t.sort])).toEqual([
      ["A", 0],
      ["B", 1],
    ]);

    await deleteTestimonial(editor, a.id);
    await deleteTestimonial(editor, b.id);
    // The photo stays in the library, now free to delete.
    expect((await mediaUsage([photo.id])).get(photo.id) ?? []).toEqual([]);
    await deleteMedia(editor, photo.id);
    expect(await db.select().from(cmsTestimonials).where(inArray(cmsTestimonials.id, [a.id, b.id]))).toEqual([]);
  });
});
