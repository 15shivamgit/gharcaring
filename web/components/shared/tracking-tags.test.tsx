import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { renderToString } from "react-dom/server";
import en from "@/messages/en.json";
import { CONSENT_KEY, consentBannerOpen } from "@/lib/consent/consent";
import { TrackingTags } from "./tracking-tags";
import { CookieChoices } from "./cookie-choices";

// AC-T22 (09 §7.13): the cookie banner, and no third-party script before "Accept".

vi.mock("next/script", () => ({
  default: ({ id, src, children }: { id: string; src?: string; children?: string }) => (
    <script data-testid={`script-${id}`} data-src={src}>
      {children}
    </script>
  ),
}));

const all = { ga4: "G-AB12CD34EF", metaPixel: "123456789012345", googleAds: "AW-123456789" };
const t = en.cookies;
const banner = () => screen.queryByTestId("consent-banner");
const scripts = () => Array.from(document.querySelectorAll("script[data-testid]")).map((s) => s.getAttribute("data-testid"));

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

describe("TrackingTags", () => {
  it("the server sends nothing: no banner, no script", () => {
    const html = renderToString(<TrackingTags ids={all} privacyHref="/en/privacy" t={t} />);
    expect(html).toBe("");
  });

  it("asks first; Reject loads nothing and is remembered", () => {
    const { unmount } = render(<TrackingTags ids={all} privacyHref="/en/privacy" t={t} />);
    expect(banner()).toHaveTextContent(t.text);
    expect(screen.getByRole("link", { name: t.privacy })).toHaveAttribute("href", "/en/privacy");
    expect(consentBannerOpen()).toBe(true);
    expect(scripts()).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: t.reject }));
    expect(banner()).toBeNull();
    expect(consentBannerOpen()).toBe(false);
    expect(scripts()).toEqual([]);
    expect(JSON.parse(localStorage.getItem(CONSENT_KEY)!)).toMatchObject({ choice: "denied", kinds: ["ga4", "ads", "pixel"] });
    unmount();
    render(<TrackingTags ids={all} privacyHref="/en/privacy" t={t} />);
    expect(banner()).toBeNull();
  });

  it("Accept loads one gtag.js with both configs and the Meta Pixel; ids go in as JSON strings", () => {
    render(<TrackingTags ids={all} privacyHref="/en/privacy" t={t} />);
    fireEvent.click(screen.getByRole("button", { name: t.accept }));
    expect(scripts()).toEqual(["script-gtag-src", "script-gtag-init", "script-meta-pixel"]);
    expect(screen.getByTestId("script-gtag-src")).toHaveAttribute("data-src", "https://www.googletagmanager.com/gtag/js?id=G-AB12CD34EF");
    expect(screen.getByTestId("script-gtag-init").textContent).toContain(`gtag('config',"G-AB12CD34EF");gtag('config',"AW-123456789");`);
    expect(screen.getByTestId("script-meta-pixel").textContent).toContain(`fbq('init',"123456789012345")`);
  });

  it("only the tags that are set; a new kind of tag asks again; Cookie choices re-opens", () => {
    localStorage.setItem(CONSENT_KEY, JSON.stringify({ choice: "granted", kinds: ["ads"] }));
    const { unmount } = render(<TrackingTags ids={{ ga4: "", metaPixel: "", googleAds: "AW-123456789" }} privacyHref="/hi/privacy" t={t} />);
    expect(banner()).toBeNull();
    expect(screen.getByTestId("script-gtag-src")).toHaveAttribute("data-src", "https://www.googletagmanager.com/gtag/js?id=AW-123456789");
    expect(screen.queryByTestId("script-meta-pixel")).toBeNull();
    unmount();

    render(
      <>
        <TrackingTags ids={{ ga4: "", metaPixel: "123456789012345", googleAds: "AW-123456789" }} privacyHref="/en/privacy" t={t} />
        <CookieChoices label={t.choices} />
      </>,
    );
    expect(banner()).not.toBeNull(); // the pixel is new
    expect(screen.queryByTestId("script-gtag-src")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: t.accept }));
    expect(scripts()).toEqual(["script-gtag-src", "script-gtag-init", "script-meta-pixel"]);
    expect(screen.getByTestId("script-gtag-init").textContent).toContain(`gtag('config',"AW-123456789");`);
    act(() => fireEvent.click(screen.getByTestId("cookie-choices")));
    expect(banner()).not.toBeNull();
    expect(scripts()).toHaveLength(3); // still accepted until answered again
    fireEvent.click(screen.getByRole("button", { name: t.reject }));
    expect(banner()).toBeNull();
    expect(scripts()).toEqual([]);
  });

  it("no id set: nothing", () => {
    render(<TrackingTags ids={{ ga4: "", metaPixel: "", googleAds: "" }} privacyHref="/en/privacy" t={t} />);
    expect(banner()).toBeNull();
    expect(scripts()).toEqual([]);
  });
});
