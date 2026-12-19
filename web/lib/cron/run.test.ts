import { beforeEach, describe, expect, it, vi } from "vitest";

// AC-T16 (09 §6.8): every cron run is recorded for Integrations health, best effort.

const h = vi.hoisted(() => ({ db: null as unknown, calls: [] as { op: string; values: unknown }[], fail: false }));
vi.mock("@/lib/db/client", () => ({ getDb: () => h.db }));

function fakeDb() {
  return {
    insert: () => ({
      values: (values: unknown) => ({
        onDuplicateKeyUpdate: async ({ set }: { set: unknown }) => {
          if (h.fail) throw Object.assign(new Error("db down"), { code: "ECONNREFUSED" });
          h.calls.push({ op: "start", values: { values, set } });
        },
      }),
    }),
    update: () => ({
      set: (values: unknown) => ({
        where: async () => {
          if (h.fail) throw new Error("db down");
          h.calls.push({ op: "finish", values });
        },
      }),
    }),
  };
}

const { runCronJob, errorCode } = await import("./run");

beforeEach(() => {
  h.db = fakeDb();
  h.calls = [];
  h.fail = false;
});

function clock(...times: number[]) {
  return () => times.shift()!;
}

describe("runCronJob", () => {
  it("records the start, then ok with the duration, and answers the job's result", async () => {
    await expect(runCronJob("dispatch", async () => ({ advanced: 2 }), clock(1_000, 3_500))).resolves.toEqual({ advanced: 2 });
    expect(h.calls).toEqual([
      {
        op: "start",
        values: {
          values: { job: "dispatch", lastStartedAt: new Date(1_000), lastFinishedAt: null, lastStatus: "running", lastDurationMs: null, lastError: null },
          set: { lastStartedAt: new Date(1_000), lastStatus: "running" },
        },
      },
      { op: "finish", values: { lastFinishedAt: new Date(3_500), lastStatus: "ok", lastDurationMs: 2_500, lastError: null } },
    ]);
  });

  it("records a failure with a short code and throws it on", async () => {
    const boom = Object.assign(new Error("secret data"), { code: "BOOKING_LOCKED" });
    await expect(runCronJob("broadcasts", async () => Promise.reject(boom), clock(0, 10))).rejects.toBe(boom);
    expect(h.calls[1]).toEqual({ op: "finish", values: { lastFinishedAt: new Date(10), lastStatus: "error", lastDurationMs: 10, lastError: "BOOKING_LOCKED" } });
  });

  it("a record that can't be written is logged and never stops the job; no database, nothing recorded", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    h.fail = true;
    await expect(runCronJob("dispatch", async () => "done")).resolves.toBe("done");
    expect(warn).toHaveBeenCalledWith("[cron] dispatch: couldn't record the run (ECONNREFUSED)");
    expect(warn).toHaveBeenCalledWith("[cron] dispatch: couldn't record the run (Error)");
    warn.mockRestore();
    h.db = null;
    h.fail = false;
    await expect(runCronJob("dispatch", async () => 1)).resolves.toBe(1);
    expect(h.calls).toEqual([]);
  });

  it("error codes are short and safe", () => {
    expect(errorCode(new TypeError("x"))).toBe("TypeError");
    expect(errorCode(Object.assign(new Error("x"), { code: 1205 }))).toBe("1205");
    expect(errorCode("text")).toBe("Error");
    expect(errorCode(Object.assign(new Error("x"), { code: "a b/c" }))).toBe("a_b_c");
    expect(errorCode(Object.assign(new Error("x"), { code: "" }))).toBe("Error");
    expect(errorCode(Object.assign(new Error("x"), { code: "x".repeat(150) }))).toHaveLength(100);
  });
});
