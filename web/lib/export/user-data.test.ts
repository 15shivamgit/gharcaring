import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Actor } from "@/lib/auth/actor";
import { ROLE_PERMISSIONS } from "@/lib/auth/permissions";

// P8-T02 (guides/05 §5.1): the DPDP data export's JSON — bookings with their money, reviews by
// booking code, the audit row; the queries are covered by test:db (520).

const data = vi.hoisted(() => ({ loadUserData: vi.fn() }));
const audit = vi.hoisted(() => ({ writeAudit: vi.fn() }));
vi.mock("@/lib/data/user-data", () => data);
vi.mock("@/lib/services/audit", () => audit);
vi.mock("@/lib/db/client", () => ({ requireDb: () => "db" }));
const { exportUserData, USER_EXPORT_VERSION } = await import("./user-data");

const owner: Actor = { userId: "u1", role: "admin", staff: { role: "super_admin", cities: [], permissions: ROLE_PERMISSIONS.super_admin } };
const NOW = new Date("2033-01-11T20:00:00Z"); // 12 Jan in India

beforeEach(() => vi.clearAllMocks());

describe("exportUserData", () => {
  it("nests money under each booking, names reviews by code, audits and names the file", async () => {
    data.loadUserData.mockResolvedValue({
      profile: { id: "c1", role: "customer", fullName: "Sita", phone: "+919876543210" },
      phone: "+919876543210",
      addresses: [{ city: "Patna" }],
      bookings: [
        { id: "b1", code: "GC-1", customerId: "c1", status: "completed", address: { line1: "12 Station Rd", city: "Patna", pincode: "800001" }, issueNote: "Leaks", cancelReason: null },
        { id: "b2", code: "GC-2", customerId: "m9", status: "cancelled", address: { line1: "4 Gandhi Path", landmark: "Temple", city: "Begusarai", pincode: "851101" }, issueNote: "Noisy since Sunday", cancelReason: "Moving house" },
      ],
      payments: [{ bookingId: "b1", amountPaise: 9900 }],
      refunds: [
        { bookingId: "b1", amountPaise: 100 },
        { bookingId: "b2", amountPaise: 50, reason: "Customer's words" },
      ],
      invoices: [{ bookingId: "b1", number: "GC/INV/1" }],
      reviewsGiven: [
        { bookingId: "b1", rating: 5 },
        { bookingId: "gone", rating: 3 },
      ],
      complaintsRaised: [
        { bookingId: "b1", category: "damage", description: "Scratched the door", photoFileIds: ["f1", "f2"], status: "resolved" },
        { bookingId: "gone", category: "other", description: "", photoFileIds: [], status: "open" },
      ],
      chatMessages: [
        { bookingId: "b1", sentAt: "2033-01-10T05:00:00.000Z", text: "Gate no. 2", photoFileId: null, hiddenAt: null },
        { bookingId: "gone", sentAt: "2033-01-10T05:01:00.000Z", text: "", photoFileId: "f3", hiddenAt: "2033-01-10T06:00:00.000Z" },
      ],
      chatBlocks: [
        { bookingId: "b1", blockedAt: "2033-01-10T07:00:00.000Z" },
        { bookingId: null, blockedAt: "2033-01-10T08:00:00.000Z" },
      ],
      notifications: [
        { type: "booking_confirmed", params: { code: "GC-1" }, readAt: null, createdAt: "2033-01-09T05:00:00.000Z" },
        { type: "chat_message", params: { name: "Raju", text: "I live nearby", messageId: "m1" }, readAt: null, createdAt: "2033-01-10T05:00:00.000Z" },
      ],
      optIns: [],
      enquiries: [],
      partner: null,
    });
    const out = await exportUserData(owner, "c1", { now: NOW });
    expect(data.loadUserData).toHaveBeenCalledWith(owner, "c1");
    expect(out.filename).toBe("gharcare-data-c1-2033-01-12.json");
    const json = JSON.parse(out.json);
    expect(json).toMatchObject({ exportVersion: USER_EXPORT_VERSION, exportedAt: NOW.toISOString(), account: { id: "c1", phone: "+919876543210" }, partner: null });
    expect(json.bookings).toEqual([
      {
        code: "GC-1",
        status: "completed",
        address: { line1: "12 Station Rd", city: "Patna", pincode: "800001" },
        issueNote: "Leaks",
        cancelReason: null,
        as: "customer",
        payments: [{ amountPaise: 9900 }],
        refunds: [{ amountPaise: 100 }],
        invoices: [{ number: "GC/INV/1" }],
      },
      // P8-T05: a technician's job is someone else's home — only the area, none of their words.
      { code: "GC-2", status: "cancelled", address: { city: "Begusarai", pincode: "851101" }, issueNote: null, cancelReason: null, as: "technician", payments: [], refunds: [], invoices: [] },
    ]);
    expect(json.reviewsGiven).toEqual([
      { booking: "GC-1", rating: 5 },
      { booking: null, rating: 3 },
    ]);
    expect(json.complaintsRaised).toEqual([
      { booking: "GC-1", category: "damage", description: "Scratched the door", status: "resolved", photos: 2 },
      { booking: null, category: "other", description: "", status: "open", photos: 0 },
    ]);
    // P9-T13: their own chat messages, also a hidden one; no file ids.
    expect(json.chatMessages).toEqual([
      { booking: "GC-1", sentAt: "2033-01-10T05:00:00.000Z", text: "Gate no. 2", photo: false, removedByGharCare: false },
      { booking: null, sentAt: "2033-01-10T05:01:00.000Z", text: "", photo: true, removedByGharCare: true },
    ]);
    // P9-T14: whom they blocked, by the booking (gone when it was deleted).
    expect(json.chatBlocks).toEqual([
      { booking: "GC-1", blockedAt: "2033-01-10T07:00:00.000Z" },
      { booking: null, blockedAt: "2033-01-10T08:00:00.000Z" },
    ]);
    // A chat notification quotes the other person: that it came, not their words.
    expect(json.notifications.map((n: { type: string; params: unknown }) => [n.type, n.params])).toEqual([
      ["booking_confirmed", { code: "GC-1" }],
      ["chat_message", {}],
    ]);
    expect(audit.writeAudit).toHaveBeenCalledWith("db", owner, { action: "privacy.export", targetTable: "profiles", targetId: "c1" });
  });

  it("uses today by default and passes refusals through without an audit row", async () => {
    data.loadUserData.mockRejectedValueOnce(new Error("FORBIDDEN"));
    await expect(exportUserData(owner, "x")).rejects.toThrow("FORBIDDEN");
    expect(audit.writeAudit).not.toHaveBeenCalled();
    data.loadUserData.mockResolvedValue({ profile: {}, phone: null, addresses: [], bookings: [], payments: [], refunds: [], invoices: [], reviewsGiven: [], complaintsRaised: [], chatMessages: [], chatBlocks: [], notifications: [], optIns: [], enquiries: [], partner: null });
    expect((await exportUserData(owner, "x")).filename).toMatch(/^gharcare-data-x-\d{4}-\d{2}-\d{2}\.json$/);
  });
});
