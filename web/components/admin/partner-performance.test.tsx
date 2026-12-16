import { describe, expect, it } from "vitest";
import { render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { EMPTY_COUNTS, metricsOf, type RawCounts, type Thresholds } from "@/lib/partners/performance";
import { isFlagged, metricText, PartnerPerformance } from "./partner-performance";

// AC-T06 (09 §6.3): the partner page's Performance section and the value formats.

const t = en.admin.quality;
const T: Thresholds = { minRating: 3.8, maxDropPercent: 15, minAcceptancePercent: 50, minOnTimePercent: 80, maxOutOfRange: 3, minSample: 5 };
const counts: RawCounts = { ...EMPTY_COUNTS, offers: 10, accepted: 4, responded: 10, responseSeconds: 1250, assigned: 5, dropped: 0, arrivals: 5, onTime: 5, ratings: 6, ratingTotal: 27, completed: 5 };

describe("metricText", () => {
  it("percent, seconds or minutes, one-decimal rating, counts; empty values are a dash", () => {
    const m = metricsOf(counts);
    expect(metricText("acceptance", m, t)).toBe("40%");
    expect(metricText("responseSeconds", m, t)).toBe("2 min 5 s");
    expect(metricText("responseSeconds", { ...m, responseSeconds: 45 }, t)).toBe("45 s");
    expect(metricText("rating", m, t)).toBe("4.5");
    expect(metricText("outOfRange", m, t)).toBe("0");
    expect(metricText("jobs", m, t)).toBe("5");
    expect(metricText("complaints", m, t)).toBe("0%");
    expect(metricText("complaints", metricsOf({ ...counts, complaints: 1 }), t)).toBe("20%");
    expect(metricText("revisit", m, t)).toBe("0%");
    expect(metricText("drop", metricsOf(EMPTY_COUNTS), t)).toBe("—");
    expect(metricText("drop", null, t)).toBe("—");
  });

  it("only metrics with a threshold can be flagged", () => {
    expect(isFlagged("acceptance", ["acceptance"])).toBe(true);
    expect(isFlagged("jobs", ["acceptance"])).toBe(false);
    expect(isFlagged("drop", [])).toBe(false);
  });
});

describe("PartnerPerformance", () => {
  it("each metric next to the city average; a flagged value is marked; the thresholds link when allowed", () => {
    render(
      <PartnerPerformance
        counts={counts}
        metrics={metricsOf(counts)}
        flags={["acceptance"]}
        cityAverage={metricsOf({ ...counts, accepted: 8 })}
        city="Begusarai"
        thresholds={T}
        settingsHref="/en/admin/settings?tab=quality"
        t={t}
      />,
    );
    expect(screen.getByRole("columnheader", { name: "Begusarai average" })).toBeInTheDocument();
    const acceptance = screen.getByRole("row", { name: /Acceptance rate/ });
    expect(within(acceptance).getAllByRole("cell").map((c) => c.textContent)).toEqual([`40% (${t.below})`, "80%"]);
    expect(acceptance.querySelector("[data-flagged]")).not.toBeNull();
    expect(screen.getByRole("row", { name: /Avg rating/ }).querySelector("[data-flagged]")).toBeNull();
    expect(screen.getByRole("link", { name: t.thresholds })).toHaveAttribute("href", "/en/admin/settings?tab=quality");
    expect(screen.getByText(/From 10 offers, 5 assigned jobs, 5 arrivals and 6 reviews/)).toBeInTheDocument();
  });

  it("no city: a plain 'City average' column of dashes; no thresholds link", () => {
    render(<PartnerPerformance counts={EMPTY_COUNTS} metrics={metricsOf(EMPTY_COUNTS)} flags={[]} cityAverage={null} city={null} thresholds={T} settingsHref={null} t={t} />);
    expect(screen.getByRole("columnheader", { name: t.avgNone })).toBeInTheDocument();
    expect(screen.queryByRole("link")).toBeNull();
  });
});
