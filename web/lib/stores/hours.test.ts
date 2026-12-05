import { describe, expect, it } from "vitest";
import { directionsHref, hoursLines } from "./hours";
import { formatClock } from "@/lib/utils/dates";

// Store hours as shown on the Contact page and the admin list (P3-T15).

const T = { hours: "{open} – {close}", closedOn: "Closed on {days}", openAllWeek: "Open every day" };
const DAYS = { mon: "Mon", tue: "Tue", wed: "Wed", thu: "Thu", fri: "Fri", sat: "Sat", sun: "Sun" };

describe("store hours", () => {
  it("formats wall-clock times without shifting them", () => {
    expect(formatClock("09:00", "en").replace(/\s/g, " ")).toMatch(/^9:00 am$/i);
    expect(formatClock("19:30", "en").replace(/\s/g, " ")).toMatch(/^7:30 pm$/i);
  });

  it("lists closed days in weekday order, or open every day", () => {
    expect(hoursLines({ open: "09:00", close: "19:00", closed: ["sun", "mon"] }, "en", T, DAYS)[1]).toBe("Closed on Mon, Sun");
    expect(hoursLines({ open: "09:00", close: "19:00", closed: [] }, "en", T, DAYS)[1]).toBe("Open every day");
  });

  it("links directions to the store's point", () => {
    expect(directionsHref({ lat: 25.4182, lng: 86.1272 })).toBe("https://www.google.com/maps/dir/?api=1&destination=25.4182,86.1272");
  });
});
