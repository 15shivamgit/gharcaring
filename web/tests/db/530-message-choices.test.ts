import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq, inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { uuidv7 } from "@/lib/db/ids";
import { adminAuditLog, cmsSettings, marketingSubscribers, profiles } from "@/lib/db/schema";
import type { Actor } from "@/lib/auth/actor";
import { getOwnMessageChoices, messageChoiceTimes } from "@/lib/data/message-choices";
import { saveMessageChoices } from "@/lib/services/message-choices";
import { acceptConsent } from "@/lib/services/consent";
import { deleteOwnAccount } from "@/lib/services/account-deletion";
import { exportUserData } from "@/lib/export/user-data";
import { CONSENT_SETTINGS_KEY, consentVersionAt, pagesToAccept, parseConsentState } from "@/lib/legal/consent";
import { readConsentValue } from "@/lib/data/cms";
import { AppError, type ErrorCode } from "@/lib/errors";
import { createTestMechanic, createTestStaff, createTestUser, deleteTestUsers } from "./helpers";

// P8-T01 (guides/05 §5.2): the optional message choices — offers and tips (customers, a
// marketing_subscribers row) and updates on WhatsApp (profiles.whatsapp_opt_in_at) — saved from
// sign-up, the re-consent sheet and the profile.

const db = requireDb();
const users: string[] = [];
const phones: string[] = [];
let owner: Actor;

async function rejects(work: Promise<unknown>, code: ErrorCode) {
  const error = await work.catch((e: unknown) => e);
  expect(error, `expected ${code}`).toBeInstanceOf(AppError);
  expect((error as AppError).code).toBe(code);
}

async function subscriberRows(phone: string) {
  return db.select().from(marketingSubscribers).where(eq(marketingSubscribers.phone, phone));
}

async function optInAt(userId: string) {
  const [row] = await db.select({ at: profiles.whatsappOptInAt }).from(profiles).where(eq(profiles.id, userId));
  return row!.at;
}

async function customer() {
  const c = await createTestUser("customer");
  users.push(c.userId);
  phones.push(c.phone);
  return c;
}

beforeAll(async () => {
  owner = await createTestUser("admin");
  users.push(owner.userId);
});

afterAll(async () => {
  if (phones.length) await db.delete(marketingSubscribers).where(inArray(marketingSubscribers.phone, phones));
  await db.delete(adminAuditLog).where(inArray(adminAuditLog.targetId, users));
  await deleteTestUsers(users);
  await closeDb();
});

describe("who may save", () => {
  it("staff aren't asked; the input must be two booleans", async () => {
    const ops = await createTestStaff("ops_agent");
    users.push(ops.userId);
    await rejects(saveMessageChoices(ops, { marketing: true, whatsapp: true }), "FORBIDDEN");
    await rejects(getOwnMessageChoices(ops), "FORBIDDEN");
    const c = await customer();
    await rejects(saveMessageChoices(c, { marketing: "on", whatsapp: true }), "VALIDATION");
    await rejects(saveMessageChoices(c, { marketing: true }), "VALIDATION");
  });
});

describe("a customer", () => {
  it("starts with both off, opts in, keeps the first times, withdraws, opts in again", async () => {
    const c = await customer();
    expect(await getOwnMessageChoices(c)).toEqual({ marketing: false, whatsapp: false });

    const t1 = new Date("2033-02-01T05:00:00Z");
    await saveMessageChoices(c, { marketing: true, whatsapp: true }, { now: t1 });
    expect(await getOwnMessageChoices(c)).toEqual({ marketing: true, whatsapp: true });
    let [row] = await subscriberRows(c.phone);
    expect(row).toMatchObject({ userId: c.userId, channels: ["whatsapp", "sms"], source: "app", unsubscribedAt: null });
    expect(row!.consentAt.toISOString()).toBe(t1.toISOString());
    expect((await optInAt(c.userId))!.toISOString()).toBe(t1.toISOString());

    // Saving the same again keeps the first consent times.
    await saveMessageChoices(c, { marketing: true, whatsapp: true }, { now: new Date("2033-02-02T05:00:00Z") });
    expect(await messageChoiceTimes(c.userId)).toEqual({ marketingSince: t1, whatsappSince: t1 });

    // Unticking withdraws: unsubscribed by the user, WhatsApp off.
    const t2 = new Date("2033-02-03T05:00:00Z");
    await saveMessageChoices(c, { marketing: false, whatsapp: false }, { now: t2 });
    [row] = await subscriberRows(c.phone);
    expect(row!.unsubscribedAt!.toISOString()).toBe(t2.toISOString());
    expect(row!.unsubscribedBy).toBe(c.userId);
    expect(await optInAt(c.userId)).toBeNull();
    expect(await getOwnMessageChoices(c)).toEqual({ marketing: false, whatsapp: false });

    // Ticking again re-subscribes the same row with a new consent time.
    const t3 = new Date("2033-02-04T05:00:00Z");
    await saveMessageChoices(c, { marketing: true, whatsapp: false }, { now: t3 });
    const rows = await subscriberRows(c.phone);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ unsubscribedAt: null, unsubscribedBy: null, source: "app" });
    expect(rows[0]!.consentAt.toISOString()).toBe(t3.toISOString());
    expect(await getOwnMessageChoices(c)).toEqual({ marketing: true, whatsapp: false });
  });

  it("sees an opt-in from a website form ticked, and unticking it unsubscribes that row", async () => {
    const c = await customer();
    await db.insert(marketingSubscribers).values({ id: uuidv7(), userId: null, phone: c.phone, channels: ["whatsapp", "sms"], consentAt: new Date("2033-01-05T05:00:00Z"), source: "contact_page" });
    expect(await getOwnMessageChoices(c)).toEqual({ marketing: true, whatsapp: false });
    // Ticked again: nothing changes (the first consent and its source stay).
    await saveMessageChoices(c, { marketing: true, whatsapp: false });
    expect((await subscriberRows(c.phone))[0]).toMatchObject({ source: "contact_page", unsubscribedAt: null });
    await saveMessageChoices(c, { marketing: false, whatsapp: false });
    expect((await subscriberRows(c.phone))[0]!.unsubscribedBy).toBe(c.userId);
  });

  it("re-consent: a new version asks once; I agree stores the choices and the version", async () => {
    const c = await customer();
    const before = await readConsentValue();
    const version = consentVersionAt(new Date("2033-03-01T00:00:00Z"));
    await db
      .insert(cmsSettings)
      .values({ key: CONSENT_SETTINGS_KEY, value: { bumps: [{ version, slug: "privacy", partnersOnly: false }] } })
      .onDuplicateKeyUpdate({ set: { value: { bumps: [{ version, slug: "privacy", partnersOnly: false }] } } });
    try {
      const state = parseConsentState(await readConsentValue());
      expect(pagesToAccept(state, "customer", "2026-12-01")).toEqual(["privacy"]);
      expect(await acceptConsent(c, { marketing: false, whatsapp: true })).toEqual({ version });
      const [p] = await db.select({ v: profiles.consentVersion, at: profiles.whatsappOptInAt }).from(profiles).where(eq(profiles.id, c.userId));
      expect(p!.v).toBe(version);
      expect(p!.at).not.toBeNull();
      expect(pagesToAccept(state, "customer", p!.v)).toBeNull();
      expect(await subscriberRows(c.phone)).toHaveLength(0);
      // Bad choices: nothing is stored, the sheet stays.
      await db.update(profiles).set({ consentVersion: "2026-12-01" }).where(eq(profiles.id, c.userId));
      await rejects(acceptConsent(c, { marketing: 1 }), "VALIDATION");
      const [after] = await db.select({ v: profiles.consentVersion }).from(profiles).where(eq(profiles.id, c.userId));
      expect(after!.v).toBe("2026-12-01");
    } finally {
      if (before === null || before === undefined) await db.delete(cmsSettings).where(eq(cmsSettings.key, CONSENT_SETTINGS_KEY));
      else await db.update(cmsSettings).set({ value: before }).where(eq(cmsSettings.key, CONSENT_SETTINGS_KEY));
    }
  });

  it("deleting the account withdraws both, even a website-form row; a deleted account can't save", async () => {
    const c = await customer();
    await db.insert(marketingSubscribers).values({ id: uuidv7(), userId: null, phone: c.phone, channels: ["whatsapp", "sms"], consentAt: new Date(), source: "service_page" });
    await saveMessageChoices(c, { marketing: true, whatsapp: true });
    await deleteOwnAccount(c);
    expect(await optInAt(c.userId)).toBeNull();
    expect((await subscriberRows(c.phone))[0]!.unsubscribedAt).not.toBeNull();
    await rejects(saveMessageChoices(c, { marketing: true, whatsapp: true }), "ACCOUNT_DELETED");
  });
});

describe("a partner", () => {
  it("is never subscribed to offers; WhatsApp job updates are stored; staff see and export them", async () => {
    const m = await createTestMechanic("approved");
    users.push(m.userId);
    phones.push(m.phone);
    const at = new Date("2033-02-10T05:00:00Z");
    await saveMessageChoices(m, { marketing: true, whatsapp: true }, { now: at });
    expect(await subscriberRows(m.phone)).toHaveLength(0);
    expect(await getOwnMessageChoices(m)).toEqual({ marketing: false, whatsapp: true });
    expect(await messageChoiceTimes(m.userId)).toEqual({ marketingSince: null, whatsappSince: at });
    const out = await exportUserData(owner, m.userId);
    expect(JSON.parse(out.json).account.whatsappOptInAt).toBe(at.toISOString());
  });

  it("an unknown profile has no choices", async () => {
    expect(await messageChoiceTimes(uuidv7())).toEqual({ marketingSince: null, whatsappSince: null });
  });
});
