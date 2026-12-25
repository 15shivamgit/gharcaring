import { describe, expect, it } from "vitest";
import {
  barPercent,
  earliestNeeded,
  jobsFromEntries,
  jobsInPeriod,
  lastDays,
  methodKey,
  parsePeriod,
  periodStartDates,
  totalsOf,
  type JobEntryRow,
} from "./earnings";

const AC = { nameEn: "AC Repair", nameHi: "एसी रिपेयर", icon: "ac" };
// Thursday 10 Dec 2026, 10:00 IST.
const NOW = new Date("2026-12-10T04:30:00Z");
const ist = (date: string, time = "12:00") => new Date(`${date}T${time}:00+05:30`);

function job(paymentId: string, amount: number, commission: number, at: Date, paidTo: "mechanic" | "company" = "mechanic"): JobEntryRow[] {
  const base = { paymentId, createdAt: at, bookingId: `b-${paymentId}`, bookingCode: `GC-${paymentId}`, method: paidTo === "mechanic" ? ("cash" as const) : ("razorpay" as const), paidTo, category: AC };
  return [
    { ...base, entryType: "job_earning", amountPaise: amount },
    ...(commission ? [{ ...base, entryType: "commission" as const, amountPaise: -commission }] : []),
  ];
}

describe("periods", () => {
  it("parses the period, defaulting to today", () => {
    expect(parsePeriod("week")).toBe("week");
    expect(parsePeriod("month")).toBe("month");
    expect(parsePeriod("year")).toBe("today");
    expect(parsePeriod(undefined)).toBe("today");
    expect(parsePeriod(["week"])).toBe("today");
  });

  it("starts today, on Monday and on the 1st, in India time", () => {
    expect(periodStartDates(NOW)).toEqual({ today: "2026-12-10", week: "2026-12-07", month: "2026-12-01" });
    // Sunday 13 Dec → the week began Monday 7 Dec.
    expect(periodStartDates(ist("2026-12-13")).week).toBe("2026-12-07");
    // Monday is its own week start; 23:30 IST on 31 Dec is still December.
    expect(periodStartDates(ist("2026-12-14", "08:00")).week).toBe("2026-12-14");
    expect(periodStartDates(new Date("2026-12-31T18:00:00Z"))).toEqual({ today: "2026-12-31", week: "2026-12-28", month: "2026-12-01" });
    // 00:15 IST on 1 Jan (still 31 Dec in UTC) is already January.
    expect(periodStartDates(new Date("2026-12-31T18:45:00Z"))).toEqual({ today: "2027-01-01", week: "2026-12-28", month: "2027-01-01" });
  });

  it("reads back far enough for the month, the week and the 7-day chart", () => {
    expect(earliestNeeded(NOW)).toEqual(ist("2026-12-01", "00:00"));
    // 2 Jan (Saturday): the week from 28 Dec and the chart from 27 Dec reach before the month.
    expect(earliestNeeded(ist("2027-01-02"))).toEqual(ist("2026-12-27", "00:00"));
  });
});

describe("methodKey", () => {
  it("names how a job was paid", () => {
    expect(methodKey("cash", "mechanic")).toBe("cash");
    expect(methodKey("upi_direct", "mechanic")).toBe("upiOwn");
    expect(methodKey("upi_direct", "company")).toBe("upiCompany");
    expect(methodKey("razorpay", "company")).toBe("online");
  });
});

describe("jobs", () => {
  const rows = [
    ...job("p1", 100_000, 20_000, ist("2026-12-10", "09:00")),
    ...job("p2", 250_000, 50_000, ist("2026-12-08"), "company"),
    ...job("p3", 19_900, 0, ist("2026-12-02")),
    ...job("p4", 50_000, 10_000, ist("2026-11-30")), // last month, this chart
  ];

  it("one job per payment with its share, newest first; a stray commission is skipped", () => {
    const jobs = jobsFromEntries([...rows, ...job("orphan", 1, 1, NOW).slice(1)]);
    expect(jobs.map((j) => [j.paymentId, j.amountPaise, j.commissionPaise, j.sharePaise])).toEqual([
      ["p1", 100_000, 20_000, 80_000],
      ["p2", 250_000, 50_000, 200_000],
      ["p3", 19_900, 0, 19_900],
      ["p4", 50_000, 10_000, 40_000],
    ]);
    expect(jobs[0]).toMatchObject({ bookingId: "b-p1", bookingCode: "GC-p1", category: AC, method: "cash", paidTo: "mechanic", paidAt: ist("2026-12-10", "09:00") });
    // P9-T01: GharCare's coupon credit adds to the share; a job paid only by a coupon still shows.
    const credit = (paymentId: string, amount: number) => ({ ...job(paymentId, 0, 0, NOW)[0]!, entryType: "discount_credit" as const, amountPaise: amount });
    expect(jobsFromEntries([credit("c1", 5_000), ...job("c1", 14_900, 3_980, NOW)]).map((j) => [j.amountPaise, j.discountPaise, j.commissionPaise, j.sharePaise])).toEqual([[14_900, 5_000, 3_980, 15_920]]);
    expect(jobsFromEntries([credit("c2", 19_900), { ...job("c2", 0, 3_980, NOW)[1]! }]).map((j) => [j.paymentId, j.amountPaise, j.discountPaise, j.sharePaise])).toEqual([["c2", 0, 19_900, 15_920]]);
    // P9-T09: a plan visit's pay (GharCare pays it) adds to the share; with nothing to repair it is a ₹0 job.
    const plan = (paymentId: string, amount: number) => ({ ...job(paymentId, 0, 0, NOW)[0]!, entryType: "plan_visit" as const, amountPaise: amount });
    expect(jobsFromEntries([plan("v1", 15_000), ...job("v1", 50_000, 10_000, NOW)]).map((j) => [j.amountPaise, j.planPaise, j.commissionPaise, j.sharePaise])).toEqual([[50_000, 15_000, 10_000, 55_000]]);
    expect(jobsFromEntries([plan("v2", 15_000)]).map((j) => [j.paymentId, j.amountPaise, j.planPaise, j.sharePaise])).toEqual([["v2", 0, 15_000, 15_000]]);
    // Same time: the payment id decides, so the order is stable.
    expect(jobsFromEntries([...job("a", 1, 0, NOW), ...job("b", 1, 0, NOW)]).map((j) => j.paymentId)).toEqual(["b", "a"]);
  });

  it("totals per period, with who holds the money", () => {
    const jobs = jobsFromEntries(rows);
    expect(totalsOf(jobsInPeriod(jobs, "today", NOW))).toEqual({ jobs: 1, amountPaise: 100_000, commissionPaise: 20_000, sharePaise: 80_000, keptPaise: 100_000, companyPaise: 0 });
    expect(totalsOf(jobsInPeriod(jobs, "week", NOW))).toEqual({ jobs: 2, amountPaise: 350_000, commissionPaise: 70_000, sharePaise: 280_000, keptPaise: 100_000, companyPaise: 250_000 });
    expect(totalsOf(jobsInPeriod(jobs, "month", NOW))).toMatchObject({ jobs: 3, amountPaise: 369_900, sharePaise: 299_900 });
    expect(totalsOf([])).toEqual({ jobs: 0, amountPaise: 0, commissionPaise: 0, sharePaise: 0, keptPaise: 0, companyPaise: 0 });
  });

  it("the last 7 days, oldest first, with empty days; bar widths", () => {
    const days = lastDays(jobsFromEntries([...rows, ...job("p0", 30_000, 6_000, ist("2026-12-10", "18:00"))]), NOW);
    expect(days).toEqual([
      { date: "2026-12-04", sharePaise: 0 },
      { date: "2026-12-05", sharePaise: 0 },
      { date: "2026-12-06", sharePaise: 0 },
      { date: "2026-12-07", sharePaise: 0 },
      { date: "2026-12-08", sharePaise: 200_000 },
      { date: "2026-12-09", sharePaise: 0 },
      { date: "2026-12-10", sharePaise: 104_000 },
    ]);
    expect(barPercent(200_000, days)).toBe(100);
    expect(barPercent(104_000, days)).toBe(52);
    expect(barPercent(1, days)).toBe(2); // tiny but visible
    expect(barPercent(0, days)).toBe(0);
    expect(barPercent(0, lastDays([], NOW))).toBe(0);
  });
});
