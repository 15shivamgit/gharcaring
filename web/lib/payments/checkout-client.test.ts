import { afterEach, describe, expect, it, vi } from "vitest";

// P7-T02 (05 §6.2): checkout.js is added on the first tap only, once, and a failed load can retry.

async function fresh() {
  vi.resetModules();
  return import("./checkout-client");
}

const scripts = () => [...document.head.querySelectorAll("script")];

afterEach(() => {
  delete window.Razorpay;
  document.head.innerHTML = "";
  document.documentElement.style.removeProperty("--color-navy-700");
});

describe("loadCheckout", () => {
  it("adds Razorpay's script once and answers its constructor", async () => {
    const { loadCheckout, CHECKOUT_SRC } = await fresh();
    const first = loadCheckout();
    const second = loadCheckout();
    expect(scripts()).toHaveLength(1);
    const script = scripts()[0]!;
    expect(script.src).toBe(CHECKOUT_SRC);
    expect(script.async).toBe(true);
    const Ctor = vi.fn();
    window.Razorpay = Ctor as never;
    script.onload!(new Event("load"));
    await expect(first).resolves.toBe(Ctor);
    await expect(second).resolves.toBe(Ctor);
    // Loaded: no second script.
    await expect(loadCheckout()).resolves.toBe(Ctor);
    expect(scripts()).toHaveLength(1);
  });

  it("a script that loads without Razorpay, or fails, rejects; the next tap tries again", async () => {
    const { loadCheckout } = await fresh();
    const empty = loadCheckout();
    scripts()[0]!.onload!(new Event("load"));
    await expect(empty).rejects.toThrow("checkout missing");

    const failing = loadCheckout();
    expect(scripts()).toHaveLength(2);
    scripts()[1]!.onerror!(new Event("error"));
    await expect(failing).rejects.toThrow("checkout load failed");
    expect(scripts()).toHaveLength(1); // the failed one is removed

    loadCheckout();
    expect(scripts()).toHaveLength(2);
  });
});

describe("checkoutColor", () => {
  it("reads the navy token from the page, or leaves Razorpay's default", async () => {
    const { checkoutColor } = await fresh();
    expect(checkoutColor()).toBeUndefined();
    document.documentElement.style.setProperty("--color-navy-700", " #123b69 ");
    expect(checkoutColor()).toBe("#123b69");
  });
});
