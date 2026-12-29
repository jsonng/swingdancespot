import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TEXAS_SEED_VENUES } from "../server/db";
import { SEED_BANDS } from "../server/bands";
import { buildScheduleSummary, nextOccurrence, occurrenceOn, upcomingOccurrences, clockFromInstant } from "../shared/schedule";
import type { Band, Venue } from "../shared/types";
import { citySlug, groupDirectory, renderCityPageHtml, renderStatePageHtml } from "../worker/seo";

const venue = TEXAS_SEED_VENUES.find((v) => v.id === "lakeway-big-band-bash-republic-of-texas-big-band")!;
const band = SEED_BANDS.find((b) => b.id === "republic-of-texas-big-band")!;
const fullVenue = (): Venue => ({
  ...venue, origin: "seed", submittedAt: null,
  community: { confirmationCount: 0 } as unknown as Venue["community"],
});
const clock = (iso: string) => clockFromInstant(new Date(iso));

function render(v: Venue = fullVenue()) {
  const dir = groupDirectory([v], [band as Band]);
  const state = dir.stateMap.get("TX")!;
  const city = dir.cityMap.get(citySlug("Lakeway", "TX"))!;
  return [renderCityPageHtml(city, state), renderStatePageHtml(state)];
}
function gigEvents(html: string): Record<string, any>[] {
  const out: Record<string, any>[] = [];
  const walk = (x: any): void => {
    if (Array.isArray(x)) x.forEach(walk);
    else if (x && typeof x === "object") {
      if (x["@type"] === "DanceEvent") out.push(x);
      else Object.values(x).forEach(walk);
    }
  };
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) walk(JSON.parse(m[1]));
  return out;
}

describe("Lakeway Big Band Bash monthly schedule", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-29T19:00:00Z"));
  });
  afterEach(() => vi.useRealTimers());

  it("generates only the second Monday of each month", () => {
    expect(venue.schedule).toMatchObject({ frequency: "monthly", daysOfWeek: [1], weekOfMonth: [2], socialTime: "7:00 PM – 9:00 PM" });
    expect(upcomingOccurrences(venue, clock("2026-12-29T19:00:00Z"), 4)).toEqual([
      { date: "2027-01-11", certainty: "confirmed" },
      { date: "2027-02-08", certainty: "confirmed" },
      { date: "2027-03-08", certainty: "confirmed" },
      { date: "2027-04-12", certainty: "confirmed" },
    ]);
    for (const other of ["2027-01-04", "2027-01-18", "2027-01-25"]) expect(occurrenceOn(venue.schedule, other)).toBeNull();
    expect(buildScheduleSummary(venue.schedule)).toContain("2nd Monday of each month");
  });

  it("renders the next monthly gig on city and state pages and in structured data", () => {
    for (const html of render()) {
      const events = gigEvents(html).filter((e) => e.performer?.name === "Republic of Texas Big Band");
      expect(events.length).toBeGreaterThan(0);
      for (const e of events) {
        expect(e.startDate).toBe("2027-01-11T19:00:00-06:00");
        expect(e.endDate).toBe("2027-01-11T21:00:00-06:00");
        expect(e.eventSchedule).toBeUndefined();
        expect(e.offers.price).toBe("0");
      }
      expect(html).toContain("Next date:</strong> Monday, January 11, 2027");
    }
  });

  it("moves to the following month after the gig ends and skips excluded dates", () => {
    // 9:30 PM Central on January 11.
    vi.setSystemTime(new Date("2027-01-12T03:30:00Z"));
    expect(nextOccurrence(venue, clock("2027-01-12T03:30:00Z"))?.date).toBe("2027-02-08");
    expect(gigEvents(render()[0])[0].startDate).toBe("2027-02-08T19:00:00-06:00");
    const v = fullVenue();
    const excluded = { ...v, schedule: { ...v.schedule, excludedDates: ["2027-02-08"] } };
    expect(gigEvents(render(excluded)[0])[0].startDate).toBe("2027-03-08T19:00:00-06:00");
  });
});
