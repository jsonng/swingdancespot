import { describe, expect, it } from "vitest";
import { TEXAS_SEED_VENUES } from "../server/db";
import {
  isExcludedDate,
  matchInRange,
  nextOccurrence,
  occurrenceOn,
  occurrencesBetween,
  upcomingOccurrences,
  type CentralNow,
} from "../shared/schedule";
import type { Schedule, VenueRecord } from "../shared/types";

const DEC_20: CentralNow = { date: "2026-12-20", minutes: 12 * 60 };

const ass = () => {
  const venue = TEXAS_SEED_VENUES.find((v) => v.id === "austin-swing-syndicate-thursday");
  if (!venue) throw new Error("missing austin-swing-syndicate-thursday");
  return venue;
};

describe("per-venue excludedDates", () => {
  it("austin-swing-syndicate-thursday carries excludedDates [2026-12-24]", () => {
    expect(ass().schedule.excludedDates).toEqual(["2026-12-24"]);
  });

  it("austin-swing-syndicate-thursday does NOT occur on 2026-12-24", () => {
    const venue = ass();
    expect(occurrenceOn(venue.schedule, "2026-12-24")).toBeNull();
    expect(matchInRange(venue, "2026-12-24", "2026-12-24", { date: "2026-12-24", minutes: 12 * 60 })).toBeNull();
    expect(
      occurrencesBetween(venue, "2026-12-17", "2027-01-07", DEC_20).map((o) => o.date), // range starts at today (Dec 20)
    ).toEqual(["2026-12-31", "2027-01-07"]);
  });

  it("from 2026-12-20, its next occurrence is 2026-12-31", () => {
    const venue = ass();
    expect(nextOccurrence(venue, DEC_20)?.date).toBe("2026-12-31");
    expect(upcomingOccurrences(venue, DEC_20, 3).map((o) => o.date)).toEqual([
      "2026-12-31",
      "2027-01-07",
      "2027-01-14",
    ]);
    // Starting on the excluded date itself also skips ahead to the next Thursday.
    expect(nextOccurrence(venue, { date: "2026-12-24", minutes: 12 * 60 })?.date).toBe("2026-12-31");
  });

  it("venues without excludedDates behave identically to before", () => {
    const holidays = new Set([
      "austin-swing-syndicate-thursday",
      "swing-junction-new-braunfels",
      "swing-junction-tuesday-swing-lindy-new-braunfels",
    ]);
    const others = TEXAS_SEED_VENUES.filter((v) => !holidays.has(v.id));
    expect(others.length).toBeGreaterThan(0);
    for (const venue of others) {
      expect(venue.schedule.excludedDates).toBeUndefined();
      const withEmpty: VenueRecord = { ...venue, schedule: { ...venue.schedule, excludedDates: [] } };
      expect(nextOccurrence(withEmpty, DEC_20)).toEqual(nextOccurrence(venue, DEC_20));
      expect(upcomingOccurrences(withEmpty, DEC_20, 6)).toEqual(upcomingOccurrences(venue, DEC_20, 6));
    }
    // Other Thursday venues still land on Christmas Eve: no global holiday rule.
    const thursday = others.find(
      (v) => v.schedule.frequency === "weekly" && (v.schedule.daysOfWeek ?? []).includes(4),
    );
    expect(thursday).toBeDefined();
    expect(occurrenceOn(thursday!.schedule, "2026-12-24")).toBe("confirmed");
    expect(nextOccurrence(thursday!, { date: "2026-12-24", minutes: 12 * 60 })?.date).toBe("2026-12-24");
  });

  it("only skips the listed dates, for monthly schedules too", () => {
    const monthly: Schedule = {
      frequency: "monthly",
      daysOfWeek: [6],
      weekOfMonth: [2],
      lessonTime: null,
      socialTime: null,
      scheduleSummary: "2nd Saturday",
      excludedDates: ["2027-01-09"],
    };
    expect(isExcludedDate(monthly, "2027-01-09")).toBe(true);
    expect(occurrenceOn(monthly, "2027-01-09")).toBeNull();
    expect(occurrenceOn(monthly, "2026-12-12")).toBe("confirmed");
    expect(occurrenceOn(monthly, "2027-02-13")).toBe("confirmed");
    const venue = { schedule: monthly };
    expect(nextOccurrence(venue, DEC_20)?.date).toBe("2027-02-13");
  });
});
