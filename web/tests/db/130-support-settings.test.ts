import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inArray } from "drizzle-orm";
import { closeDb, requireDb } from "@/lib/db/client";
import { appSettings } from "@/lib/db/schema";
import { getAllSettings } from "@/lib/data/settings";
import { seedCatalog } from "@/db/seed/catalog";
import { setSettingFromCli } from "@/db/seed/settings";
import { supportContactFrom } from "@/lib/support/links";

// P2-T12: the support number and WhatsApp text live in app_settings; `db:seed --set` writes them.

const db = requireDb();
const KEYS = ["support_phone", "support_whatsapp", "whatsapp_greeting"];
let saved: { key: string; value: unknown }[] = [];

beforeAll(async () => {
  await seedCatalog(db);
  saved = await db.select({ key: appSettings.key, value: appSettings.value }).from(appSettings).where(inArray(appSettings.key, KEYS));
});

afterAll(async () => {
  await db.delete(appSettings).where(inArray(appSettings.key, KEYS));
  if (saved.length) await db.insert(appSettings).values(saved);
  await closeDb();
});

describe("db:seed --set", () => {
  it("stores a phone as text, and the app reads it as the support contact", async () => {
    expect(await setSettingFromCli(db, "support_phone=+919876543210")).toEqual({ key: "support_phone", value: "+919876543210" });
    await setSettingFromCli(db, "support_whatsapp=");
    const contact = supportContactFrom(await getAllSettings());
    expect(contact).toMatchObject({ phone: "+919876543210", whatsapp: "+919876543210" });
  });

  it("reads JSON values (the greeting object)", async () => {
    const greeting = { en: "Hello GharCare", hi: "नमस्ते GharCare" };
    await setSettingFromCli(db, `whatsapp_greeting=${JSON.stringify(greeting)}`);
    expect((await getAllSettings()).whatsapp_greeting).toEqual(greeting);
  });

  it("refuses unknown keys, bad values and a missing =", async () => {
    await expect(setSettingFromCli(db, "made_up=1")).rejects.toThrow(/Unknown setting/);
    await expect(setSettingFromCli(db, "support_phone=12345")).rejects.toThrow(/Invalid value/);
    await expect(setSettingFromCli(db, "support_phone")).rejects.toThrow(/key=value/);
    expect((await getAllSettings()).support_phone).toBe("+919876543210");
  });
});
