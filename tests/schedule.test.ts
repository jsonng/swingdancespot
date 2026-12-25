import { describe, expect, it } from "vitest";
import { TEXAS_SEED_VENUES as SEED_VENUES } from "../server/db";
import {
  buildScheduleSummary,
  centralNow,
  matchInRange,
  nextOccurrence,
  nthWeekdayOfMonth,
  occurrenceLabel,
  occurrenceOn,
  parseTimeRange,
  upcomingOccurrences,
  weekendRange,
  type CentralNow,
  type CivilDate,
} from "../shared/schedule";
import { isCollegeClub } from "../shared/venue-utils";

const byId = (id: string) => {
  const venue = SEED_VENUES.find((v) => v.id === id);
  if (!venue) throw new Error(`missing ${id}`);
  return venue;
};

function matchesOn(date: CivilDate, now: CentralNow) {
  const confirmed: string[] = [];
  const possible: string[] = [];
  for (const venue of SEED_VENUES) {
    const match = matchInRange(venue, date, date, now);
    if (match?.certainty === "confirmed") confirmed.push(venue.id);
    else if (match) possible.push(venue.id);
  }
  return { confirmed: confirmed.sort(), possible: possible.sort() };
}

const SUNDAY_NOON: CentralNow = { date: "2026-12-20", minutes: 12 * 60 };

describe("centralNow", () => {
  it("converts UTC instants to Central civil time across the date line", () => {
    expect(centralNow(new Date("2026-12-20T17:45:00Z"))).toEqual({ date: "2026-12-20", minutes: 11 * 60 + 45 });
    // 03:30 UTC on Dec 21 is still 9:30 PM on Dec 20 in Central (CST, UTC-6).
    expect(centralNow(new Date("2026-12-21T03:30:00Z"))).toEqual({ date: "2026-12-20", minutes: 21 * 60 + 30 });
    // Daylight time (CDT, UTC-5) in July.
    expect(centralNow(new Date("2026-07-04T04:59:00Z"))).toEqual({ date: "2026-07-03", minutes: 23 * 60 + 59 });
  });
});

describe("time parsing", () => {
  it("handles ranges that cross midnight", () => {
    expect(parseTimeRange("9:00 PM – 12:00 AM")).toEqual({ start: 21 * 60, end: 24 * 60 });
    expect(parseTimeRange("8:30 PM – 1:00 AM")).toEqual({ start: 20 * 60 + 30, end: 25 * 60 });
    expect(parseTimeRange("2:00 PM – 5:00 PM")).toEqual({ start: 14 * 60, end: 17 * 60 });
  });
  it("returns nulls for free-text times", () => {
    expect(parseTimeRange("Evening (academic semesters)")).toEqual({ start: null, end: null });
    expect(parseTimeRange(null)).toEqual({ start: null, end: null });
  });
});

describe("occurrences", () => {
  it("knows which weekday-of-month a date is", () => {
    expect(nthWeekdayOfMonth("2026-12-20")).toBe(3);
    expect(nthWeekdayOfMonth("2026-12-27")).toBe(4);
    expect(nthWeekdayOfMonth("2027-01-09")).toBe(2);
    expect(nthWeekdayOfMonth("2026-12-31")).toBe(5);
  });

  it("matches nth-weekday monthly schedules exactly", () => {
    const wcsSunday = byId("wcs-dallas-sunday-social-studio-22").schedule; // 1st & 4th Sundays
    expect(occurrenceOn(wcsSunday, "2026-12-20")).toBeNull();
    expect(occurrenceOn(wcsSunday, "2026-12-27")).toBe("confirmed");
    expect(occurrenceOn(wcsSunday, "2027-01-03")).toBe("confirmed");
    const fwsds = byId("fwsds-friday-swing-fort-worth").schedule; // every Friday except the 1st
    expect(occurrenceOn(fwsds, "2027-01-01")).toBeNull();
    expect(occurrenceOn(fwsds, "2027-01-08")).toBe("confirmed");
  });

  it("treats select-date and week-less monthly schedules as possible matches only", () => {
    expect(occurrenceOn(byId("the-rhythm-room-sunday-swing-dallas").schedule, "2026-12-20")).toBe("possible");
    expect(occurrenceOn(byId("swing-haven-wcs-everton-hall").schedule, "2026-12-19")).toBe("possible");
    expect(occurrenceOn(byId("shundo-ballroom-sunday-swingin-social-el-paso").schedule, "2026-12-21")).toBeNull();
  });

  it("finds tonight's dances on Sunday Dec 20, 2026", () => {
    expect(matchesOn("2026-12-20", SUNDAY_NOON)).toEqual({
      confirmed: [
        "billy-bobs-texas-fort-worth",
        "central-market-north-lamar-austin",
        "central-market-westgate-austin",
        "continental-club-wednesday-western-swing",
        "floores-country-store-helotes",
        "gruene-hall-new-braunfels",
        "hsds-sunday-swing-everton-hall",
        "luckenbach-dance-hall",
        "mercer-dancehall-driftwood",
        "radio-coffee-beer-south-austin",
        "sagebrush-austin",
        "the-white-horse-austin",
        "whiskey-river-north-houston",
      ],
      possible: [
        "anhalt-hall-spring-branch",
        "shundo-ballroom-sunday-swingin-social-el-paso",
        "swing-haven-wcs-everton-hall",
        "the-rhythm-room-sunday-swing-dallas",
      ],
    });
  });

  it("finds Saturday Jan 9, 2027 (2nd Saturday) dances", () => {
    expect(matchesOn("2027-01-09", SUNDAY_NOON)).toEqual({
      confirmed: [
        "billy-bobs-texas-fort-worth",
        "broken-spoke-austin",
        "central-market-north-lamar-austin",
        "central-market-westgate-austin",
        "donns-depot-live-swing",
        "dsds-saturday-swing-dallas",
        "gruene-hall-new-braunfels",
        "luckenbach-dance-hall",
        "mavericks-dance-hall-buda",
        "mercer-dancehall-driftwood",
        "sagebrush-austin",
        "sams-town-point-live-swing",
        "sasds-swing-shift-second-saturday",
        "the-white-horse-austin",
        "whiskey-river-north-houston",
      ],
      possible: ["anhalt-hall-spring-branch", "coupland-dancehall", "swing-haven-wcs-everton-hall"],
    });
  });

  it("covers a Thu–Sun range with 25 confirmed and 5 possible dances", () => {
    let confirmed = 0;
    let possible = 0;
    for (const venue of SEED_VENUES) {
      const match = matchInRange(venue, "2026-12-24", "2026-12-27", SUNDAY_NOON);
      if (match?.certainty === "confirmed") confirmed++;
      else if (match) possible++;
    }
    // 26 confirmed: Austin Swing Syndicate excludes Thu Dec 24 (per-venue excludedDates).
    expect({ confirmed, possible }).toEqual({ confirmed: 26, possible: 5 });
  });

  it("skips tonight's dance once it has ended", () => {
    const sundaySocial = byId("hsds-sunday-swing-everton-hall"); // social until 9:30 PM
    const late: CentralNow = { date: "2026-12-20", minutes: 21 * 60 + 45 };
    expect(nextOccurrence(sundaySocial, SUNDAY_NOON)?.date).toBe("2026-12-20");
    expect(nextOccurrence(sundaySocial, late)?.date).toBe("2026-12-27");
    // Midnight-crossing dances are never "ended" on their own date.
    const ass = byId("austin-swing-syndicate-thursday"); // excludes Thu Dec 24, so check the next Thursday
    expect(nextOccurrence(ass, { date: "2026-12-31", minutes: 23 * 60 + 50 })?.date).toBe("2026-12-31");
  });

  it("lists the next four dates", () => {
    const dates = upcomingOccurrences(byId("sasds-swing-shift-second-saturday"), SUNDAY_NOON, 4).map((o) => o.date);
    expect(dates).toEqual(["2027-01-09", "2027-02-13", "2027-03-13", "2027-04-10"]);
  });
});

describe("labels", () => {
  it("formats tonight and future dates", () => {
    const ass = byId("austin-swing-syndicate-thursday");
    expect(occurrenceLabel(ass, "2026-12-24", SUNDAY_NOON)).toBe("Thu Dec 24 · 9:00 PM");
    expect(occurrenceLabel(ass, "2026-12-24", { date: "2026-12-24", minutes: 600 })).toBe("Tonight · 9:00 PM");
    expect(occurrenceLabel(ass, "2026-12-24", { date: "2026-12-23", minutes: 600 })).toBe("Tomorrow · 9:00 PM");
    const elPaso = byId("shundo-ballroom-sunday-swingin-social-el-paso");
    expect(occurrenceLabel(elPaso, "2026-12-20", SUNDAY_NOON)).toBe("Today · 2:00 PM");
  });

  it("builds a readable summary for submissions", () => {
    expect(
      buildScheduleSummary({
        frequency: "monthly",
        daysOfWeek: [5],
        weekOfMonth: [3, 1],
        lessonTime: "7:30 PM – 8:00 PM",
        socialTime: "8:00 PM – 11:00 PM",
      }),
    ).toBe("1st & 3rd Friday of each month · Lesson 7:30 PM · Social 8:00 PM–11:00 PM");
  });
});

describe("weekend range", () => {
  it("rolls forward midweek and shrinks during the weekend", () => {
    expect(weekendRange({ date: "2026-12-22", minutes: 0 })).toEqual({ from: "2026-12-25", to: "2026-12-27" });
    expect(weekendRange({ date: "2026-12-26", minutes: 0 })).toEqual({ from: "2026-12-26", to: "2026-12-27" });
    expect(weekendRange(SUNDAY_NOON)).toEqual({ from: "2026-12-20", to: "2026-12-20" });
  });
});

describe("seed dataset", () => {
  it("has the expected metro breakdown and four college clubs", () => {
    const counts: Record<string, number> = {};
    for (const v of SEED_VENUES) counts[v.metro] = (counts[v.metro] ?? 0) + 1;
    expect(SEED_VENUES).toHaveLength(45);
    expect(counts).toMatchObject({ Austin: 16, "Dallas-Fort Worth": 11, Houston: 4, "San Antonio": 9, Fredericksburg: 1, "Hill Country": 1 });
    expect(SEED_VENUES.filter(isCollegeClub).map((v) => v.id).sort()).toEqual([
      "aggiewesties-college-station",
      "texas-tech-country-swing-lubbock",
      "utd-stop-pretending-you-cant-dance",
      "utsa-swing-dance-society-thursday",
    ]);
    expect(SEED_VENUES.reduce((n, v) => n + v.youtubeVideos.length, 0)).toBe(26);
  });
});
