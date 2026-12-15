import { describe, expect, it } from "vitest";
import { DELETED_NAME, ERASE_AFTER_DAYS, deletedEmail, eraseOn, phoneHash, scrubSnapshot } from "./erasure";

describe("erasure rules", () => {
  it("erases 30 days after deletion", () => {
    expect(ERASE_AFTER_DAYS).toBe(30);
    expect(eraseOn(new Date("2026-12-01T10:00:00Z")).toISOString()).toBe("2026-12-31T10:00:00.000Z");
  });

  it("hashes a phone with the secret: 64 hex, stable, different per secret and number", () => {
    const a = phoneHash("+919876543210", "s1");
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(phoneHash("+919876543210", "s1")).toBe(a);
    expect(phoneHash("+919876543210", "s2")).not.toBe(a);
    expect(phoneHash("+919876543211", "s1")).not.toBe(a);
    expect(a).not.toContain("9876543210");
  });

  it("refuses to hash without a secret", () => {
    expect(() => phoneHash("+919876543210", "")).toThrow(/secret/);
  });

  it("keeps only the city and PIN of an address", () => {
    expect(scrubSnapshot({ label: "Home", line1: "12 Boring Road", area: "Patliputra", landmark: "Near park", city: "Patna", pincode: "800001" })).toEqual({
      label: "",
      line1: "",
      area: "",
      landmark: null,
      city: "Patna",
      pincode: "800001",
    });
  });

  it("names and emails an erased account", () => {
    expect(DELETED_NAME).toBe("Deleted user");
    expect(deletedEmail("abc")).toBe("deleted-abc@deleted.invalid");
  });
});
