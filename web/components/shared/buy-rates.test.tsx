import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";
import en from "@/messages/en.json";
import hi from "@/messages/hi.json";
import type { Messages } from "@/lib/i18n/dictionaries";
import { ServiceRates } from "./buy-rates";

// P8-T18 (06 §16): a scrap pickup's service page lists "We buy at" instead of the repair prices.

const rates = [
  { key: "newspaper", en: "Newspaper", hi: "अख़बार", unit: "kg" as const, rate_paise: 1400 },
  { key: "old_ac", en: "Old AC", hi: "पुराना AC", unit: "piece" as const, rate_paise: 250000 },
];

describe("ServiceRates", () => {
  it("scrap: the buying rates per kg / piece", () => {
    render(<ServiceRates service={{ kind: "scrap", rateCard: [], buyRates: rates }} t={en as unknown as Messages} locale="en" />);
    const list = screen.getByTestId("buy-rates");
    expect(list).toHaveTextContent("Newspaper₹14 / kg");
    expect(list).toHaveTextContent("Old AC₹2,500 / piece");
  });

  it("scrap in Hindi; a repair shows its rate card", () => {
    const { rerender } = render(<ServiceRates service={{ kind: "scrap", rateCard: [], buyRates: rates }} t={hi as unknown as Messages} locale="hi" />);
    expect(screen.getByTestId("buy-rates")).toHaveTextContent("अख़बार₹14 / किलो");
    rerender(<ServiceRates service={{ kind: "repair", rateCard: [], buyRates: [] }} t={en as unknown as Messages} locale="en" />);
    expect(screen.queryByTestId("buy-rates")).toBeNull();
    expect(screen.getByText(en.services.ratesEmpty)).toBeInTheDocument();
  });
});
