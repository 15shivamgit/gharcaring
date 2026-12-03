import { eq } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";
import { appSettings, serviceAreas, serviceCategories } from "@/lib/db/schema";
import { uuidv7 } from "@/lib/db/ids";
import { categoryInput, type CategoryInput } from "@/lib/validation/catalog";
import { SETTINGS } from "@/lib/settings/registry";

/*
 * Catalog seed (P2-T01). Safe to run again and again: it only inserts what is missing and never
 * overwrites rows an admin may have edited (prices, texts, active flags).
 *
 * ⚠ Rate-card prices are DRAFT values for Begusarai (₹ ranges, stored in paise). The owner and
 * the first mechanics confirm them (P0-T00) — then edit them in the admin console (P2-T11).
 */

const r = (rupees: number) => rupees * 100;

type Item = [key: string, en: string, hi: string, kind: "part" | "labour", min: number, max: number];
const card = (items: Item[]) =>
  items.map(([key, en, hi, kind, min, max]) => ({ key, en, hi, kind, min_paise: r(min), max_paise: r(max) }));

export const SEED_CATEGORIES: CategoryInput[] = [
  {
    slug: "ac-repair",
    icon: "ac",
    nameEn: "AC Repair",
    nameHi: "AC रिपेयर",
    descriptionEn:
      "Cooling problems, water leakage, noise, gas refill and regular servicing for split and window ACs.",
    descriptionHi: "स्प्लिट और विंडो AC के लिए ठंडा न करना, पानी टपकना, आवाज़, गैस रिफ़िल और नियमित सर्विस।",
    inspectionFeePaise: r(199),
    commonIssues: [
      { en: "Not cooling", hi: "ठंडा नहीं कर रहा" },
      { en: "Water leaking", hi: "पानी टपक रहा है" },
      { en: "Making noise", hi: "आवाज़ कर रहा है" },
      { en: "Not turning on", hi: "चालू नहीं हो रहा" },
      { en: "Bad smell", hi: "बदबू आ रही है" },
      { en: "Regular service", hi: "नियमित सर्विस" },
    ],
    rateCard: card([
      ["jet_service", "Jet service (deep clean)", "जेट सर्विस (गहरी सफ़ाई)", "labour", 500, 900],
      ["gas_top_up", "Gas top-up", "गैस टॉप-अप", "part", 900, 1500],
      ["gas_refill", "Gas refill (full)", "गैस रिफ़िल (पूरी)", "part", 1800, 3000],
      ["capacitor", "Capacitor change", "कैपेसिटर बदलना", "part", 300, 600],
      ["fan_motor", "Fan motor change", "फ़ैन मोटर बदलना", "part", 1500, 3500],
      ["pcb_repair", "PCB repair", "PCB रिपेयर", "labour", 1200, 3000],
      ["split_install", "Split AC installation", "स्प्लिट AC इंस्टॉलेशन", "labour", 1200, 1800],
    ]),
    sortOrder: 10,
  },
  {
    slug: "fridge-repair",
    icon: "fridge",
    nameEn: "Fridge Repair",
    nameHi: "फ़्रिज रिपेयर",
    descriptionEn:
      "Not cooling, ice build-up, noise, leakage and compressor or thermostat problems for single and double door fridges.",
    descriptionHi:
      "सिंगल और डबल डोर फ़्रिज के लिए ठंडा न करना, बर्फ़ जमना, आवाज़, लीकेज, कंप्रेसर या थर्मोस्टेट की समस्या।",
    inspectionFeePaise: r(149),
    commonIssues: [
      { en: "Not cooling", hi: "ठंडा नहीं कर रहा" },
      { en: "Too much ice", hi: "बहुत बर्फ़ जम रही है" },
      { en: "Water leaking", hi: "पानी टपक रहा है" },
      { en: "Making noise", hi: "आवाज़ कर रहा है" },
      { en: "Not turning on", hi: "चालू नहीं हो रहा" },
    ],
    rateCard: card([
      ["relay_overload", "Relay / overload change", "रिले / ओवरलोड बदलना", "part", 250, 500],
      ["thermostat", "Thermostat change", "थर्मोस्टेट बदलना", "part", 400, 900],
      ["defrost_timer", "Defrost timer change", "डीफ़्रॉस्ट टाइमर बदलना", "part", 400, 800],
      ["door_gasket", "Door gasket change", "दरवाज़े की रबर बदलना", "part", 600, 1200],
      ["gas_refill", "Gas refill", "गैस रिफ़िल", "part", 1200, 2500],
      ["compressor", "Compressor change", "कंप्रेसर बदलना", "part", 4500, 8000],
    ]),
    sortOrder: 20,
  },
  {
    slug: "ro-service",
    icon: "ro",
    nameEn: "RO Service",
    nameHi: "RO सर्विस",
    descriptionEn:
      "Filter and membrane change, low water flow, taste issues and general servicing for RO water purifiers.",
    descriptionHi: "RO प्यूरीफ़ायर के लिए फ़िल्टर व मेम्ब्रेन बदलना, कम पानी आना, स्वाद की समस्या और सामान्य सर्विस।",
    inspectionFeePaise: r(99),
    commonIssues: [
      { en: "Low water flow", hi: "पानी कम आ रहा है" },
      { en: "Water tastes bad", hi: "पानी का स्वाद ख़राब है" },
      { en: "Leaking", hi: "लीकेज हो रहा है" },
      { en: "Not turning on", hi: "चालू नहीं हो रहा" },
      { en: "Filter change", hi: "फ़िल्टर बदलना है" },
    ],
    rateCard: card([
      ["general_service", "General service", "सामान्य सर्विस", "labour", 300, 500],
      ["filter_set", "Filter set (sediment + carbon)", "फ़िल्टर सेट (सेडिमेंट + कार्बन)", "part", 600, 1200],
      ["uv_lamp", "UV lamp change", "UV लैंप बदलना", "part", 400, 900],
      ["membrane", "RO membrane change", "RO मेम्ब्रेन बदलना", "part", 1200, 2500],
      ["pump", "Booster pump change", "बूस्टर पंप बदलना", "part", 1500, 2800],
    ]),
    sortOrder: 30,
  },
  {
    slug: "geyser-repair",
    icon: "geyser",
    nameEn: "Geyser Repair",
    nameHi: "गीज़र रिपेयर",
    descriptionEn: "Not heating, leakage, tripping and new installation for electric geysers.",
    descriptionHi: "इलेक्ट्रिक गीज़र के लिए गर्म न होना, लीकेज, ट्रिपिंग और नया इंस्टॉलेशन।",
    inspectionFeePaise: r(149),
    commonIssues: [
      { en: "Not heating", hi: "गर्म नहीं हो रहा" },
      { en: "Water leaking", hi: "पानी टपक रहा है" },
      { en: "MCB trips", hi: "MCB गिर जाता है" },
      { en: "New installation", hi: "नया इंस्टॉलेशन" },
    ],
    rateCard: card([
      ["safety_valve", "Safety valve change", "सेफ़्टी वाल्व बदलना", "part", 200, 450],
      ["thermostat", "Thermostat change", "थर्मोस्टेट बदलना", "part", 250, 600],
      ["heating_element", "Heating element change", "हीटिंग एलिमेंट बदलना", "part", 400, 900],
      ["installation", "Installation", "इंस्टॉलेशन", "labour", 400, 800],
      ["tank_leak", "Tank leak repair", "टैंक लीकेज रिपेयर", "labour", 500, 1500],
    ]),
    isFeatured: true,
    featuredLabelEn: "Winter special",
    featuredLabelHi: "सर्दी स्पेशल",
    sortOrder: 40,
  },
  {
    slug: "induction-repair",
    icon: "induction",
    nameEn: "Induction Repair",
    nameHi: "इंडक्शन रिपेयर",
    descriptionEn: "Not heating, error codes, power and panel problems for induction cooktops.",
    descriptionHi: "इंडक्शन कुकटॉप के लिए गर्म न होना, एरर कोड, पावर और पैनल की समस्या।",
    inspectionFeePaise: r(149),
    commonIssues: [
      { en: "Not heating", hi: "गर्म नहीं हो रहा" },
      { en: "Shows an error code", hi: "एरर कोड दिखा रहा है" },
      { en: "Not turning on", hi: "चालू नहीं हो रहा" },
      { en: "Buttons not working", hi: "बटन काम नहीं कर रहे" },
    ],
    rateCard: card([
      ["fan", "Cooling fan change", "कूलिंग फ़ैन बदलना", "part", 200, 400],
      ["sensor", "Temperature sensor change", "टेम्परेचर सेंसर बदलना", "part", 200, 500],
      ["display_panel", "Display / button panel", "डिस्प्ले / बटन पैनल", "part", 400, 1000],
      ["coil", "Coil change", "कॉइल बदलना", "part", 500, 1000],
      ["power_board", "Power board (IGBT) repair", "पावर बोर्ड (IGBT) रिपेयर", "part", 600, 1500],
    ]),
    sortOrder: 50,
  },
  {
    slug: "washing-machine-repair",
    icon: "washingMachine",
    nameEn: "Washing Machine",
    nameHi: "वॉशिंग मशीन",
    descriptionEn: "Not spinning, not draining, noise, leakage and error codes for top and front load machines.",
    descriptionHi: "टॉप और फ़्रंट लोड मशीन के लिए स्पिन न होना, पानी न निकलना, आवाज़, लीकेज और एरर कोड।",
    inspectionFeePaise: r(199),
    commonIssues: [
      { en: "Not spinning", hi: "स्पिन नहीं हो रही" },
      { en: "Not draining", hi: "पानी नहीं निकल रहा" },
      { en: "Water not filling", hi: "पानी नहीं भर रहा" },
      { en: "Making noise", hi: "आवाज़ कर रही है" },
      { en: "Shows an error code", hi: "एरर कोड दिखा रही है" },
    ],
    rateCard: card([
      ["belt", "Belt change", "बेल्ट बदलना", "part", 300, 600],
      ["inlet_valve", "Inlet valve change", "इनलेट वाल्व बदलना", "part", 500, 900],
      ["drain_pump", "Drain pump change", "ड्रेन पंप बदलना", "part", 800, 1500],
      ["bearing", "Drum bearing change", "ड्रम बेयरिंग बदलना", "labour", 1200, 2500],
      ["pcb_repair", "PCB repair", "PCB रिपेयर", "labour", 1200, 3500],
      ["spin_motor", "Motor change", "मोटर बदलना", "part", 1500, 3500],
    ]),
    sortOrder: 60,
  },
];

/** Cities from the overview (lib/catalog/services.ts CITIES); only the pilot city is active. */
export const SEED_AREAS = [
  { city: "Begusarai", centerLat: 25.4182, centerLng: 86.1272, radiusKm: 15, isActive: true },
  { city: "Patna", centerLat: 25.5941, centerLng: 85.1376, radiusKm: 15, isActive: false },
  { city: "Samastipur", centerLat: 25.856, centerLng: 85.781, radiusKm: 12, isActive: false },
  { city: "Khagaria", centerLat: 25.5022, centerLng: 86.4671, radiusKm: 12, isActive: false },
  { city: "Muzaffarpur", centerLat: 26.1209, centerLng: 85.3647, radiusKm: 12, isActive: false },
  { city: "Darbhanga", centerLat: 26.1542, centerLng: 85.8918, radiusKm: 12, isActive: false },
];

type SeedDb = MySql2Database<typeof schema>;

export type SeedResult = { categories: number; areas: number; settings: number };

/** Inserts missing categories (by slug), areas (by city) and settings (by key). */
export async function seedCatalog(db: SeedDb): Promise<SeedResult> {
  const result: SeedResult = { categories: 0, areas: 0, settings: 0 };

  for (const input of SEED_CATEGORIES) {
    const data = categoryInput.parse(input); // the seed obeys the same rules as the admin
    const [existing] = await db
      .select({ id: serviceCategories.id })
      .from(serviceCategories)
      .where(eq(serviceCategories.slug, data.slug))
      .limit(1);
    if (existing) continue;
    await db.insert(serviceCategories).values({ ...data, id: uuidv7() });
    result.categories++;
  }

  for (const area of SEED_AREAS) {
    const [existing] = await db
      .select({ id: serviceAreas.id })
      .from(serviceAreas)
      .where(eq(serviceAreas.city, area.city))
      .limit(1);
    if (existing) continue;
    await db.insert(serviceAreas).values({ ...area, id: uuidv7() });
    result.areas++;
  }

  for (const [key, def] of Object.entries(SETTINGS)) {
    const [existing] = await db.select({ key: appSettings.key }).from(appSettings).where(eq(appSettings.key, key)).limit(1);
    if (existing) continue;
    await db.insert(appSettings).values({ key, value: def.default });
    result.settings++;
  }

  return result;
}
