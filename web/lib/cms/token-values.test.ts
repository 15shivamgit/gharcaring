import { describe, expect, it } from "vitest";
import { buildTokenValues, type TokenSources } from "./token-values";

// AC-T24 (09 §7.8): today's token values in each language.

const sources: TokenSources = {
  settings: {
    support_phone: "+919876543210",
    support_whatsapp: "",
    warranty_days: 45,
    late_cancel_fee_paise: 4950,
    late_cancel_fee_next_booking: true,
    business_name: "GharCare Services",
    business_address: "  ",
    business_gstin: "10ABCDE1234F1Z5",
    grievance_name: "Asha Devi",
    grievance_email: "grievance@example.in",
    grievance_phone: "+919812345678",
  },
  site: { email: "help@example.in", hours: "9 am – 7 pm" },
  services: [
    {
      slug: "ac-repair",
      name: { en: "AC Repair", hi: "AC रिपेयर" },
      inspectionFeePaise: 19900,
      rateCard: [
        { key: "gas_refill", en: "Gas refill", hi: "गैस भरना", kind: "part", min_paise: 80000, max_paise: 250000 },
        { key: "cleaning", en: "Cleaning", hi: "सफ़ाई", kind: "labour", min_paise: 50000, max_paise: 50000 },
      ],
    },
  ],
  onlinePayments: true,
};

describe("buildTokenValues", () => {
  it("formats settings, site settings and the catalog in the page's language", () => {
    const en = buildTokenValues(sources, "en");
    expect(en.tokens).toEqual({
      support_phone: "+91 98765 43210",
      support_whatsapp: null,
      support_email: "help@example.in",
      support_hours: "9 am – 7 pm",
      warranty_days: "45",
      late_cancel_fee: "₹49.50",
      inspection_fee_from: "₹199",
      cities_served: "Begusarai, Patna, Samastipur, Khagaria, Muzaffarpur, Darbhanga",
      "business.name": "GharCare Services",
      "business.address": null,
      "business.gstin": "10ABCDE1234F1Z5",
      "grievance.name": "Asha Devi",
      "grievance.email": "grievance@example.in",
      "grievance.phone": "+91 98123 45678",
      "fee.ac-repair": "₹199",
      "rate.ac-repair.gas_refill": "₹800 – ₹2,500",
      "rate.ac-repair.cleaning": "₹500",
    });
    expect(en.conditions).toEqual({ "payment.online_enabled": true, "late_cancel_fee.next_booking": true });
    expect(en.labels["rate.ac-repair.gas_refill"]).toBe("AC Repair: Gas refill");
    const hi = buildTokenValues(sources, "hi");
    expect(hi.tokens.cities_served).toBe("बेगूसराय, पटना, समस्तीपुर, खगड़िया, मुज़फ़्फ़रपुर, दरभंगा");
    expect(hi.labels.warranty_days).toBe("वारंटी (दिन)");
    // No services yet: no "from" fee (AC-T12).
    expect(buildTokenValues({ ...sources, services: [] }, "en").tokens.inspection_fee_from).toBeNull();
  });
});
