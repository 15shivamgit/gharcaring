import { eq } from "drizzle-orm";
import type { MySql2Database } from "drizzle-orm/mysql2";
import * as schema from "@/lib/db/schema";
import { appSettings, plans, serviceAreas, serviceCategories } from "@/lib/db/schema";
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
  // Home services beyond appliances (P8-T17, ADR-039). DRAFT fees and rates like the rest.
  {
    slug: "plumber",
    icon: "plumber",
    nameEn: "Plumber",
    nameHi: "प्लंबर",
    descriptionEn: "Leaking taps and pipes, blocked drains, toilet and wash-basin fitting, water tank and motor connections.",
    descriptionHi: "टपकते नल और पाइप, जाम नाली, टॉयलेट और वॉश-बेसिन फ़िटिंग, पानी की टंकी और मोटर कनेक्शन।",
    inspectionFeePaise: r(149),
    commonIssues: [
      { en: "Tap leaking", hi: "नल टपक रहा है" },
      { en: "Pipe leakage", hi: "पाइप लीकेज" },
      { en: "Drain blocked", hi: "नाली जाम है" },
      { en: "Toilet flush not working", hi: "टॉयलेट फ़्लश काम नहीं कर रहा" },
      { en: "Low water pressure", hi: "पानी का प्रेशर कम है" },
      { en: "New fitting", hi: "नई फ़िटिंग" },
    ],
    rateCard: card([
      ["tap_change", "Tap replacement", "नल बदलना", "labour", 150, 300],
      ["pipe_leak", "Pipe leakage repair", "पाइप लीकेज रिपेयर", "labour", 200, 600],
      ["drain_clean", "Drain unblocking", "नाली खोलना", "labour", 250, 700],
      ["flush_repair", "Flush tank repair", "फ़्लश टैंक रिपेयर", "labour", 250, 600],
      ["basin_install", "Wash-basin installation", "वॉश-बेसिन इंस्टॉलेशन", "labour", 500, 1000],
      ["motor_connect", "Water motor connection", "पानी की मोटर का कनेक्शन", "labour", 400, 900],
    ]),
    sortOrder: 70,
  },
  {
    slug: "electrician",
    icon: "electrician",
    nameEn: "Electrician",
    nameHi: "इलेक्ट्रीशियन",
    descriptionEn: "Switches and sockets, wiring faults, MCB tripping, fan and light fitting, inverter and doorbell connections.",
    descriptionHi: "स्विच और सॉकेट, वायरिंग की ख़राबी, MCB ट्रिप होना, पंखा और लाइट फ़िटिंग, इन्वर्टर और डोरबेल कनेक्शन।",
    inspectionFeePaise: r(149),
    commonIssues: [
      { en: "Switch or socket not working", hi: "स्विच या सॉकेट काम नहीं कर रहा" },
      { en: "MCB keeps tripping", hi: "MCB बार-बार ट्रिप हो रहा है" },
      { en: "Fan not working", hi: "पंखा नहीं चल रहा" },
      { en: "Light fitting", hi: "लाइट फ़िटिंग" },
      { en: "Wiring fault", hi: "वायरिंग की ख़राबी" },
      { en: "Inverter connection", hi: "इन्वर्टर कनेक्शन" },
    ],
    rateCard: card([
      ["switch_change", "Switch / socket change", "स्विच / सॉकेट बदलना", "labour", 80, 200],
      ["fan_install", "Ceiling fan installation", "सीलिंग फ़ैन इंस्टॉलेशन", "labour", 200, 400],
      ["fan_regulator", "Fan regulator change", "फ़ैन रेगुलेटर बदलना", "part", 150, 350],
      ["light_install", "Light / tube fitting", "लाइट / ट्यूब फ़िटिंग", "labour", 100, 300],
      ["mcb_change", "MCB change", "MCB बदलना", "part", 250, 600],
      ["wiring_point", "Wiring (per point)", "वायरिंग (प्रति पॉइंट)", "labour", 150, 350],
      ["inverter_connect", "Inverter connection", "इन्वर्टर कनेक्शन", "labour", 400, 900],
    ]),
    sortOrder: 80,
  },
  {
    slug: "carpenter",
    icon: "carpenter",
    nameEn: "Carpenter",
    nameHi: "कारपेंटर",
    descriptionEn: "Door and window repair, locks and handles, furniture repair, hinges, and small fittings like shelves and curtain rods.",
    descriptionHi: "दरवाज़े और खिड़की की मरम्मत, ताले और हैंडल, फ़र्नीचर रिपेयर, कब्ज़े, और शेल्फ़ व पर्दे की रॉड जैसी छोटी फ़िटिंग।",
    inspectionFeePaise: r(199),
    commonIssues: [
      { en: "Door not closing", hi: "दरवाज़ा बंद नहीं हो रहा" },
      { en: "Lock or handle broken", hi: "ताला या हैंडल टूटा है" },
      { en: "Furniture repair", hi: "फ़र्नीचर रिपेयर" },
      { en: "Hinge change", hi: "कब्ज़ा बदलना" },
      { en: "Shelf or curtain rod fitting", hi: "शेल्फ़ या पर्दे की रॉड लगाना" },
      { en: "Bed or wardrobe repair", hi: "बेड या अलमारी रिपेयर" },
    ],
    rateCard: card([
      ["door_align", "Door alignment / planing", "दरवाज़ा ठीक करना / रंदा", "labour", 250, 600],
      ["lock_install", "Lock installation", "ताला लगाना", "labour", 200, 500],
      ["hinge_change", "Hinge change", "कब्ज़ा बदलना", "part", 150, 400],
      ["handle_change", "Handle change", "हैंडल बदलना", "part", 100, 300],
      ["curtain_rod", "Curtain rod fitting", "पर्दे की रॉड लगाना", "labour", 150, 350],
      ["furniture_repair", "Furniture repair", "फ़र्नीचर रिपेयर", "labour", 400, 1500],
    ]),
    sortOrder: 90,
  },
  // Waste pickup (P8-T18, ADR-039): the owner's "kude wala" for rubbish nobody buys. An ordinary
  // paid visit: the technician sees the load and quotes from the rate card. DRAFT prices.
  {
    slug: "waste-pickup",
    icon: "waste",
    nameEn: "Waste Pickup",
    nameHi: "कचरा उठाना",
    descriptionEn:
      "We take away household rubbish nobody buys: old mattresses, broken furniture, garden waste and small amounts of building debris. No medical, chemical or other hazardous waste.",
    descriptionHi:
      "घर का ऐसा कचरा जिसे कोई नहीं ख़रीदता, हम ले जाते हैं: पुराने गद्दे, टूटा फ़र्नीचर, बगीचे का कचरा और थोड़ा मलबा। मेडिकल, केमिकल या दूसरा ख़तरनाक कचरा नहीं।",
    inspectionFeePaise: r(49),
    commonIssues: [
      { en: "Old mattress or sofa", hi: "पुराना गद्दा या सोफ़ा" },
      { en: "Broken furniture", hi: "टूटा फ़र्नीचर" },
      { en: "Garden waste", hi: "बगीचे का कचरा" },
      { en: "Building debris (malba)", hi: "मलबा" },
      { en: "After shifting house", hi: "घर बदलने के बाद का कचरा" },
    ],
    rateCard: card([
      ["small_load", "Small load (up to 2 bags)", "छोटा लोड (2 बोरी तक)", "labour", 100, 200],
      ["large_load", "Large load (3–6 bags)", "बड़ा लोड (3–6 बोरी)", "labour", 250, 500],
      ["debris_sack", "Building debris (per sack)", "मलबा (प्रति बोरी)", "labour", 50, 80],
      ["bulky_item", "Mattress / sofa / furniture (per item)", "गद्दा / सोफ़ा / फ़र्नीचर (प्रति आइटम)", "labour", 150, 400],
    ]),
    sortOrder: 100,
  },
  // P8-T18 (06 §16, ADR-039): the partner buys the scrap; DRAFT rates and margins (per kg or per
  // piece), corrected by the owner in Admin → Services. Off until scrap partners are onboarded.
  {
    slug: "scrap-pickup",
    icon: "scrap",
    nameEn: "Scrap Pickup (Kabadi)",
    nameHi: "कबाड़ पिकअप",
    descriptionEn:
      "Sell your old newspapers, cardboard, metal, plastic and old appliances from home. Our partner weighs them in front of you and pays you cash or UPI at our published rates. Pickup is free.",
    descriptionHi:
      "पुराने अख़बार, गत्ता, धातु, प्लास्टिक और पुराने उपकरण घर से बेचें। हमारा पार्टनर आपके सामने तौलकर हमारी तय दरों पर कैश या UPI से भुगतान करता है। पिकअप मुफ़्त है।",
    inspectionFeePaise: 0,
    commonIssues: [
      { en: "Newspapers & books", hi: "अख़बार और किताबें" },
      { en: "Cardboard boxes", hi: "गत्ते के डिब्बे" },
      { en: "Iron & steel", hi: "लोहा और स्टील" },
      { en: "Old appliance", hi: "पुराना उपकरण" },
      { en: "Mixed scrap", hi: "मिला-जुला कबाड़" },
    ],
    rateCard: [],
    kind: "scrap",
    buyRates: [
      { key: "newspaper", en: "Newspaper", hi: "अख़बार", unit: "kg", rate_paise: r(14), margin_paise: r(2) },
      { key: "books", en: "Books & copies", hi: "किताबें और कॉपियाँ", unit: "kg", rate_paise: r(12), margin_paise: r(2) },
      { key: "cardboard", en: "Cardboard", hi: "गत्ता", unit: "kg", rate_paise: r(8), margin_paise: r(1) },
      { key: "plastic", en: "Plastic (hard)", hi: "प्लास्टिक (सख़्त)", unit: "kg", rate_paise: r(10), margin_paise: r(2) },
      { key: "iron", en: "Iron", hi: "लोहा", unit: "kg", rate_paise: r(26), margin_paise: r(3) },
      { key: "steel", en: "Steel utensils", hi: "स्टील के बर्तन", unit: "kg", rate_paise: r(38), margin_paise: r(4) },
      { key: "aluminium", en: "Aluminium", hi: "एल्युमिनियम", unit: "kg", rate_paise: r(105), margin_paise: r(10) },
      { key: "copper", en: "Copper", hi: "ताँबा", unit: "kg", rate_paise: r(420), margin_paise: r(30) },
      { key: "brass", en: "Brass", hi: "पीतल", unit: "kg", rate_paise: r(280), margin_paise: r(20) },
      { key: "battery", en: "Inverter battery", hi: "इन्वर्टर बैटरी", unit: "piece", rate_paise: r(600), margin_paise: r(60) },
      { key: "old_fridge", en: "Old fridge", hi: "पुराना फ़्रिज", unit: "piece", rate_paise: r(900), margin_paise: r(100) },
      { key: "old_washer", en: "Old washing machine", hi: "पुरानी वॉशिंग मशीन", unit: "piece", rate_paise: r(500), margin_paise: r(60) },
      { key: "old_ac", en: "Old AC (outdoor + indoor)", hi: "पुराना AC (आउटडोर + इनडोर)", unit: "piece", rate_paise: r(2500), margin_paise: r(250) },
    ],
    isActive: false,
    sortOrder: 110,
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

/**
 * ⚠ DRAFT AMC plans (P9-T07, 06 §18.1), switched off: the owner sets the real prices and
 * technician pay in Admin → Plans before turning them on. Matched by English name.
 */
export const SEED_PLANS = [
  {
    slug: "ac-repair",
    nameEn: "AC Care",
    nameHi: "AC केयर",
    summaryEn: "2 AC services in a year. No visit fee on either; any repair is quoted as usual.",
    summaryHi: "साल में 2 बार AC सर्विस। किसी पर विज़िट फ़ीस नहीं; कोई रिपेयर हो तो एस्टिमेट हमेशा की तरह।",
    visits: 2,
    months: 12,
    pricePaise: r(349),
    technicianPayPaise: r(150),
    sortOrder: 10,
  },
  {
    slug: "ro-service",
    nameEn: "RO Care",
    nameHi: "RO केयर",
    summaryEn: "4 RO services in a year, one every 3 months. No visit fee; filters and parts are quoted as usual.",
    summaryHi: "साल में 4 बार RO सर्विस, हर 3 महीने में। विज़िट फ़ीस नहीं; फ़िल्टर और पार्ट का एस्टिमेट हमेशा की तरह।",
    visits: 4,
    months: 12,
    pricePaise: r(349),
    technicianPayPaise: r(75),
    sortOrder: 20,
  },
];

type SeedDb = MySql2Database<typeof schema>;

export type SeedResult = { categories: number; areas: number; settings: number; plans: number };

/** Inserts missing categories (by slug), areas (by city) and settings (by key). */
export async function seedCatalog(db: SeedDb): Promise<SeedResult> {
  const result: SeedResult = { categories: 0, areas: 0, settings: 0, plans: 0 };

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

  for (const { slug, ...plan } of SEED_PLANS) {
    const [existing] = await db.select({ id: plans.id }).from(plans).where(eq(plans.nameEn, plan.nameEn)).limit(1);
    if (existing) continue;
    const [category] = await db.select({ id: serviceCategories.id }).from(serviceCategories).where(eq(serviceCategories.slug, slug)).limit(1);
    if (!category) continue;
    await db.insert(plans).values({ ...plan, id: uuidv7(), categoryId: category.id, active: false });
    result.plans++;
  }

  return result;
}
