import { describe, expect, it } from "vitest";
import { CRON_JOB_NAMES } from "@/lib/cron/jobs";
import { cronBoard, cronHealth, databaseHealth, DB_LIMIT_BYTES, mapsHealth, razorpayHealth, redCount, redItems, smsHealth, type CronRunRow } from "./health";

// AC-T16 (09 §6.8): the states of the Integrations health page.

const NOW = new Date("2026-12-19T10:00:00Z");
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const MIN = 60_000;
const run = (over: Partial<CronRunRow> = {}): CronRunRow => ({ job: "dispatch", lastStartedAt: ago(30_000), lastFinishedAt: ago(29_000), lastStatus: "ok", lastDurationMs: 1000, lastError: null, ...over });

describe("cron jobs", () => {
  it("a job that never ran, failed, got stuck or is late is red", () => {
    expect(cronHealth("dispatch", null, NOW)).toMatchObject({ state: "red", reason: "never", everyMinutes: 1, run: null });
    expect(cronHealth("dispatch", run({ lastStatus: "error", lastError: "AppError" }), NOW)).toMatchObject({ state: "red", reason: "failed" });
    expect(cronHealth("dispatch", run({ lastStatus: "running", lastStartedAt: ago(121_000) }), NOW)).toMatchObject({ state: "red", reason: "stuck" });
    // A 5-minute job: late after 7.5 minutes, so a stopped job is red within one cycle.
    expect(cronHealth("cms-publish", run({ lastStartedAt: ago(7.5 * MIN) }), NOW).state).toBe("green");
    expect(cronHealth("cms-publish", run({ lastStartedAt: ago(7.5 * MIN + 1) }), NOW)).toMatchObject({ state: "red", reason: "late" });
    expect(cronHealth("anonymise-deleted-users", run({ lastStartedAt: ago(30 * 60 * MIN) }), NOW).state).toBe("green");
    expect(cronHealth("anonymise-deleted-users", run({ lastStartedAt: ago(37 * 60 * MIN) }), NOW).reason).toBe("late");
  });

  it("a slow run is amber; running or done in time is green", () => {
    expect(cronHealth("dispatch", run({ lastDurationMs: 60_001 }), NOW)).toMatchObject({ state: "amber", reason: "slow" });
    expect(cronHealth("dispatch", run({ lastDurationMs: 60_000 }), NOW)).toMatchObject({ state: "green", reason: "ok" });
    expect(cronHealth("dispatch", run({ lastDurationMs: null }), NOW).reason).toBe("ok");
    expect(cronHealth("dispatch", run({ lastStatus: "running", lastStartedAt: ago(5_000) }), NOW)).toMatchObject({ state: "green", reason: "running" });
  });

  it("the board lists every job in order, with its row or none", () => {
    const board = cronBoard([run({ job: "broadcasts" }), run({ job: "not-a-job" })], NOW);
    expect(board.map((b) => b.job)).toEqual(CRON_JOB_NAMES);
    expect(board.find((b) => b.job === "broadcasts")?.state).toBe("green");
    expect(board.find((b) => b.job === "dispatch")?.reason).toBe("never");
  });
});

describe("status SMS", () => {
  const ok = { enabled: true, configured: true, lastSentAt: ago(MIN), failed24h: 0, oldestPendingAt: null };
  it("off, not set up, failures and stuck messages", () => {
    expect(smsHealth({ ...ok, enabled: false, configured: false }, NOW)).toEqual({ state: "off", reason: "off" });
    expect(smsHealth({ ...ok, configured: false }, NOW)).toEqual({ state: "amber", reason: "notConfigured" });
    expect(smsHealth(ok, NOW)).toEqual({ state: "green", reason: "ok" });
    expect(smsHealth({ ...ok, failed24h: 4 }, NOW)).toEqual({ state: "amber", reason: "someFailures" });
    expect(smsHealth({ ...ok, failed24h: 5 }, NOW)).toEqual({ state: "red", reason: "manyFailures" });
    expect(smsHealth({ ...ok, oldestPendingAt: ago(15 * MIN) }, NOW).state).toBe("green");
    expect(smsHealth({ ...ok, oldestPendingAt: ago(15 * MIN + 1) }, NOW)).toEqual({ state: "red", reason: "stuckPending" });
  });
});

describe("Razorpay", () => {
  it("off without keys; red without the webhook secret; amber when quiet for 7 days", () => {
    expect(razorpayHealth({ configured: false, webhookSecret: false, lastWebhookAt: null }, NOW).state).toBe("off");
    expect(razorpayHealth({ configured: true, webhookSecret: false, lastWebhookAt: ago(MIN) }, NOW)).toEqual({ state: "red", reason: "noWebhookSecret" });
    expect(razorpayHealth({ configured: true, webhookSecret: true, lastWebhookAt: null }, NOW)).toEqual({ state: "amber", reason: "quiet" });
    expect(razorpayHealth({ configured: true, webhookSecret: true, lastWebhookAt: ago(7 * 24 * 60 * MIN + 1) }, NOW).reason).toBe("quiet");
    expect(razorpayHealth({ configured: true, webhookSecret: true, lastWebhookAt: ago(MIN) }, NOW)).toEqual({ state: "green", reason: "ok" });
  });
});

describe("database and maps", () => {
  it("database size against 3 GB", () => {
    expect(databaseHealth(0)).toEqual({ state: "green", percent: 0 });
    expect(databaseHealth(DB_LIMIT_BYTES * 0.699)).toEqual({ state: "green", percent: 69.9 });
    expect(databaseHealth(DB_LIMIT_BYTES * 0.7).state).toBe("amber");
    expect(databaseHealth(DB_LIMIT_BYTES * 0.9)).toEqual({ state: "red", percent: 90 });
    expect(databaseHealth(50, 100).percent).toBe(50);
  });

  it("maps errors today", () => {
    expect(mapsHealth({ configured: false, errorsToday: 0 })).toEqual({ state: "amber", reason: "notConfigured" });
    expect(mapsHealth({ configured: true, errorsToday: 0 })).toEqual({ state: "green", reason: "ok" });
    expect(mapsHealth({ configured: true, errorsToday: 19 })).toEqual({ state: "amber", reason: "someErrors" });
    expect(mapsHealth({ configured: true, errorsToday: 20 })).toEqual({ state: "red", reason: "manyErrors" });
  });

  it("counts the red lines", () => {
    expect(redCount(["red", "green", "amber", "red", "off"])).toBe(2);
  });

  it("names the red lines for the ops alert (P8-T08)", () => {
    const green = { state: "green" as const };
    const red = { state: "red" as const };
    const board = cronBoard([run({ job: "dispatch", lastStatus: "error" })], NOW);
    expect(redItems({ cron: board, sms: red, razorpay: red, database: red, maps: red })).toEqual([...board.filter((c) => c.state === "red").map((c) => `cron ${c.job}`), "SMS", "Razorpay", "database", "maps"]);
    expect(redItems({ cron: board.map((c) => ({ ...c, state: "green" as const })), sms: green, razorpay: green, database: green, maps: green })).toEqual([]);
  });
});
