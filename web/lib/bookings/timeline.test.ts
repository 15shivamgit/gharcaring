import { describe, expect, it } from "vitest";
import { buildTimeline, type TimelineEvent } from "./timeline";

const t = (minute: number) => new Date(Date.UTC(2026, 11, 3, 6, minute));
const created: TimelineEvent = { event: "created", toStatus: "pending", createdAt: t(0) };
const shape = (items: ReturnType<typeof buildTimeline>) => items.map((i) => `${i.key}:${i.state}`);

describe("buildTimeline", () => {
  it("new booking: booked is current, the normal steps follow", () => {
    expect(shape(buildTimeline({ status: "pending", createdAt: t(0) }, [created]))).toEqual([
      "booked:current",
      "assigned:upcoming",
      "on_the_way:upcoming",
      "arrived:upcoming",
      "inspecting:upcoming",
      "completed:upcoming",
    ]);
  });

  it("a warranty re-visit: the request is the booking, then approved is current (P8-T13)", () => {
    const requested: TimelineEvent = { event: "revisit_requested", toStatus: "pending", createdAt: t(0) };
    expect(shape(buildTimeline({ status: "pending", createdAt: t(0) }, [requested])).slice(0, 2)).toEqual(["booked:current", "assigned:upcoming"]);
    const approved = buildTimeline({ status: "pending", createdAt: t(0) }, [requested, { event: "revisit_approved", toStatus: null, createdAt: t(5) }]);
    expect(shape(approved).slice(0, 3)).toEqual(["booked:done", "approved:current", "assigned:upcoming"]);
    const rejected = buildTimeline({ status: "cancelled", createdAt: t(0) }, [requested, { event: "revisit_rejected", toStatus: "cancelled", createdAt: t(5) }]);
    expect(shape(rejected)).toEqual(["booked:done", "cancelled:done"]);
  });

  it("a reschedule is listed with its new date and doesn't move the current step", () => {
    const items = buildTimeline({ status: "pending", createdAt: t(0) }, [
      created,
      { event: "photos_added", toStatus: null, createdAt: t(1) },
      { event: "rescheduled", toStatus: null, createdAt: t(2), rescheduledTo: { date: "2026-12-06", slot: "12_15" } },
    ]);
    expect(shape(items).slice(0, 3)).toEqual(["booked:current", "rescheduled:done", "assigned:upcoming"]);
    expect(items[1]).toMatchObject({ at: t(2), rescheduledTo: { date: "2026-12-06", slot: "12_15" } });
  });

  it("cancelled: what happened, ending in cancelled, nothing upcoming", () => {
    expect(
      shape(
        buildTimeline({ status: "cancelled", createdAt: t(0) }, [
          created,
          { event: "assigned", toStatus: "assigned", createdAt: t(5) },
          { event: "cancelled", toStatus: "cancelled", createdAt: t(9) },
        ]),
      ),
    ).toEqual(["booked:done", "assigned:done", "cancelled:done"]);
  });

  it("on the way: earlier steps done, on_the_way current, rest upcoming", () => {
    expect(
      shape(
        buildTimeline({ status: "on_the_way", createdAt: t(0) }, [
          created,
          { event: "assigned", toStatus: "assigned", createdAt: t(5) },
          { event: "journey_started", toStatus: "on_the_way", createdAt: t(30) },
        ]),
      ),
    ).toEqual(["booked:done", "assigned:done", "on_the_way:current", "arrived:upcoming", "inspecting:upcoming", "completed:upcoming"]);
  });

  it("technician dropped: back to finding one, assignment upcoming again", () => {
    expect(
      shape(
        buildTimeline({ status: "pending", createdAt: t(0) }, [
          created,
          { event: "assigned", toStatus: "assigned", createdAt: t(5) },
          { event: "unassigned", toStatus: "pending", createdAt: t(8) },
        ]),
      ),
    ).toEqual([
      "booked:done",
      "assigned:done",
      "reassigning:current",
      "assigned:upcoming",
      "on_the_way:upcoming",
      "arrived:upcoming",
      "inspecting:upcoming",
      "completed:upcoming",
    ]);
  });

  it("falls back to the booking's createdAt when the created event is missing", () => {
    expect(buildTimeline({ status: "pending", createdAt: t(0) }, [])[0]).toEqual({ key: "booked", state: "current", at: t(0) });
  });
});
