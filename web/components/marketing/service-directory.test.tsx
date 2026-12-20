import { afterEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen, within } from "@testing-library/react";
import en from "@/messages/en.json";
import { continueHref, normaliseQuery, ServiceDirectory, type DirectoryCity, type DirectoryService } from "./service-directory";

// P8-T17 (08 §1.1 `/services`, ADR-039): search, city picker, cards and the booking summary.

const t = en.servicesPage;
const SERVICES: DirectoryService[] = [
  { slug: "ac-repair", icon: "ac", name: "AC Repair", description: "Cooling problems.", fee: "₹199", search: "ac repair ac रिपेयर cooling problems not cooling" },
  { slug: "plumber", icon: "plumber", name: "Plumber", description: "Leaking taps.", fee: "₹149", search: "plumber प्लंबर leaking taps नल टपक रहा है" },
];
const CITIES: DirectoryCity[] = [
  { key: "begusarai", name: "Begusarai", live: true },
  { key: "patna", name: "Patna", live: false },
];

function show(services = SERVICES) {
  return render(<ServiceDirectory services={services} cities={CITIES} locale="en" t={t} intro={<h1>{t.title}</h1>} />);
}
const summary = () => within(screen.getByTestId("booking-summary"));
const search = (value: string) => act(() => fireEvent.change(screen.getByRole("searchbox", { name: t.searchLabel }), { target: { value } }));

afterEach(() => vi.unstubAllGlobals());

describe("helpers", () => {
  it("normaliseQuery trims, lower-cases and squeezes spaces", () => {
    expect(normaliseQuery("  AC   Repair ")).toBe("ac repair");
  });

  it("continueHref: booking in a live city, else the city page", () => {
    expect(continueHref("hi", "plumber", CITIES[0]!)).toBe("/hi/app/book/plumber");
    expect(continueHref("en", "plumber", CITIES[1]!)).toBe("/en/patna/plumber");
  });
});

describe("ServiceDirectory", () => {
  it("lists every service with its fee and page link; the first is in the summary", () => {
    show();
    const list = within(screen.getByTestId("services-list"));
    expect(list.getAllByRole("listitem")).toHaveLength(2);
    expect(list.getByRole("link", { name: "Plumber" }).getAttribute("href")).toBe("/en/services/plumber");
    expect(list.getByText("₹149")).toBeTruthy();
    expect(summary().getByRole("heading", { name: "AC Repair" })).toBeTruthy();
    expect(summary().getByRole("link", { name: "Continue with AC Repair" }).getAttribute("href")).toBe("/en/app/book/ac-repair");
  });

  it("Book picks the service; on a desktop the page doesn't jump", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    show();
    await act(() => fireEvent.click(screen.getByRole("button", { name: "Book Plumber" })));
    expect(summary().getByRole("heading", { name: "Plumber" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Plumber" }).closest("li")?.dataset.selected).toBe("true");
    expect(scroll).not.toHaveBeenCalled();
  });

  it("on phones Book brings the summary into view and focuses it", async () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    show();
    await act(() => fireEvent.click(screen.getByRole("button", { name: "Book Plumber" })));
    expect(scroll).toHaveBeenCalled();
    expect(document.activeElement?.textContent).toBe("Plumber");
  });

  it("search matches either language; no match offers to clear", async () => {
    show();
    await search("  नल ");
    expect(within(screen.getByTestId("services-list")).getAllByRole("listitem")).toHaveLength(1);
    await search("PLUMBER");
    expect(screen.getByRole("link", { name: "Plumber" })).toBeTruthy();
    await search("chimney");
    expect(screen.getByRole("status").textContent).toContain("No service matches “chimney”.");
    await act(() => fireEvent.click(screen.getByRole("button", { name: t.clearSearch })));
    expect(within(screen.getByTestId("services-list")).getAllByRole("listitem")).toHaveLength(2);
  });

  it("a city we don't serve yet: says so and continues to the city page", async () => {
    show();
    await act(() => fireEvent.change(screen.getByTestId("services-city"), { target: { value: "patna" } }));
    expect(summary().getByText("Patna")).toBeTruthy();
    expect(summary().getByText(/We don't serve Patna yet/)).toBeTruthy();
    expect(summary().getByRole("link", { name: "Continue with AC Repair" }).getAttribute("href")).toBe("/en/patna/ac-repair");
  });

  it("nothing to show: no summary", () => {
    render(<ServiceDirectory services={[]} cities={[]} locale="en" t={t} intro={null} />);
    expect(screen.queryByTestId("booking-summary")).toBeNull();
  });
});
