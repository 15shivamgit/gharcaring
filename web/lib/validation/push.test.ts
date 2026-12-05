import { describe, expect, it } from "vitest";
import { isPushEndpoint, pushSubscriptionInput } from "./push";

// P6-T01: the push subscription a browser hands over (03-data-model §3 `push_subscriptions`).

const P256DH = `B${"A".repeat(86)}`; // 87 base64url chars = 65 bytes
const AUTH = "abcdefghijklmnopqrstu_"; // 22 chars = 16 bytes

describe("isPushEndpoint", () => {
  it.each([
    "https://fcm.googleapis.com/fcm/send/abc:APA91b",
    "https://android.googleapis.com/gcm/send/abc",
    "https://updates.push.services.mozilla.com/wpush/v2/gAAAA",
    "https://web.push.apple.com/QGuQyavXutnMH",
    "https://wns2-pn1p.notify.windows.com/w/?token=BQYAAA",
    "https://fcm.googleapis.com:443/fcm/send/abc", // the default port is fine
  ])("accepts %s", (url) => {
    expect(isPushEndpoint(url)).toBe(true);
  });

  it.each([
    ["http", "http://fcm.googleapis.com/fcm/send/abc"],
    ["another host", "https://example.com/fcm/send/abc"],
    ["a look-alike suffix", "https://evilfcm.googleapis.com.example.com/x"],
    ["a look-alike prefix", "https://notfcm.googleapis.com/x"],
    ["credentials", "https://user:pass@fcm.googleapis.com/x"],
    ["a port", "https://fcm.googleapis.com:8443/x"],
    ["spaces", "https://fcm.googleapis.com/a b"],
    ["non-ASCII", "https://fcm.googleapis.com/é"],
    ["not a URL", "fcm.googleapis.com/x"],
    ["too long", `https://fcm.googleapis.com/${"a".repeat(1000)}`],
  ])("refuses %s", (_name, url) => {
    expect(isPushEndpoint(url)).toBe(false);
  });
});

describe("pushSubscriptionInput", () => {
  const valid = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", expirationTime: null, keys: { p256dh: P256DH, auth: AUTH }, app: "partner" };

  it("takes PushSubscription.toJSON() plus the app; drops expirationTime", () => {
    expect(pushSubscriptionInput.parse(valid)).toEqual({ endpoint: valid.endpoint, keys: { p256dh: P256DH, auth: AUTH }, app: "partner" });
  });

  it("strips base64 padding", () => {
    expect(pushSubscriptionInput.parse({ ...valid, keys: { p256dh: `${P256DH}=`, auth: `${AUTH}==` } }).keys).toEqual({ p256dh: P256DH, auth: AUTH });
  });

  it.each([
    ["a short public key", { p256dh: P256DH.slice(1), auth: AUTH }],
    ["a long secret", { p256dh: P256DH, auth: `${AUTH}A` }],
    ["standard base64", { p256dh: `${P256DH.slice(1)}+`, auth: AUTH }],
    ["wrong padding", { p256dh: P256DH, auth: `${AUTH}=` }],
  ])("refuses %s", (_name, keys) => {
    expect(pushSubscriptionInput.safeParse({ ...valid, keys }).success).toBe(false);
  });

  it("refuses a bad endpoint or an unknown app", () => {
    expect(pushSubscriptionInput.safeParse({ ...valid, endpoint: "https://example.com/x" }).error?.issues[0]?.message).toBe("invalidEndpoint");
    expect(pushSubscriptionInput.safeParse({ ...valid, app: "admin" }).success).toBe(false);
  });
});
