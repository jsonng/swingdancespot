import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { D1Database } from "@cloudflare/workers-types";
import { afterAll, describe, expect, it } from "vitest";
import type { SpecialEvent } from "../shared/types";
import { eventsWithinMiles, haversineMiles } from "../shared/geo";
import { eventCalendar, eventIcs, eventTimeZone, googleCalendarUrl } from "../worker/event-calendar";
import { selectNearbyEvents } from "../worker/event-enhancements";
import { createWorkerApp, type WorkerEnv } from "../worker/index";
import { renderEventDetailHtml } from "../worker/seo";

const base: SpecialEvent = {
  id: "workshop-2027-alamo-stomp-san-antonio",
  title: "Alamo Stomp 2027",
  eventType: "workshop",
  organizer: "San Antonio Swing Dance Society",
  venueName: "New Living Spiritual Center",
  venueId: null,
  city: "San Antonio",
  metro: "San Antonio",
  state: "TX",
  address: "702 Donaldson Ave, San Antonio, TX 78201",
  lat: 29.463431,
  lng: -98.537181,
  date: "2030-04-05",
  endDate: "2030-04-07",
  lessonTime: null,
  startTime: "7:30 PM",
  endTime: "8:30 PM",
  timesSpanEvent: true,
  timezone: "America/Chicago",
  styles: ["Lindy Hop"],
  musicType: null,
  liveBand: null,
  coverCharge: null,
  ageLimit: null,
  ticketUrl: null,
  website: null,
  description: "Dance; learn, and have fun.\nBring friends.",
  tags: [],
  lastVerified: "2026-12-30",
};
const ev = (patch: Partial<SpecialEvent> = {}): SpecialEvent => ({ ...base, ...patch });
const unfold = (ics: string) => ics.replace(/\r\n /g, "");

describe("event calendar", () => {
  it("creates Google Calendar and ICS entries for a multi-day event in local daylight time", () => {
    const e = ev({ date: "2027-04-02", endDate: "2027-04-04" });
    const url = new URL(googleCalendarUrl(e)!);
    expect(url.origin + url.pathname).toBe("https://calendar.google.com/calendar/render");
    expect(url.searchParams.get("action")).toBe("TEMPLATE");
    expect(url.searchParams.get("text")).toBe(e.title);
    // 7:30 PM CDT = 00:30 UTC next day; 8:30 PM CDT = 01:30 UTC next day.
    expect(url.searchParams.get("dates")).toBe("20270403T003000Z/20270405T013000Z");
    expect(url.searchParams.get("ctz")).toBe("America/Chicago");
    expect(url.searchParams.get("details")).toContain("https://swingdancespot.com/events/" + e.id);
    expect(url.searchParams.get("location")).toContain("New Living Spiritual Center, 702 Donaldson Ave");

    const ics = eventIcs(e, new Date("2027-01-01T00:00:00Z"))!;
    expect(ics).toContain("DTSTART:20270403T003000Z\r\n");
    expect(ics).toContain("DTEND:20270405T013000Z\r\n");
    expect(ics).toContain("DTSTAMP:20270101T000000Z\r\n");
    expect(unfold(ics)).toContain("Dance\\; learn\\, and have fun.\\nBring friends.");
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics.endsWith("END:VCALENDAR\r\n")).toBe(true);
    for (const line of ics.split("\r\n")) expect(Buffer.byteLength(line, "utf8")).toBeLessThanOrEqual(75);
  });

  it("uses standard time in winter and falls back to the state's time zone", () => {
    const winter = ev({ date: "2027-01-15", endDate: null, timezone: "", startTime: "8:00 PM", endTime: null });
    expect(eventTimeZone(winter)).toBe("America/Chicago");
    expect(eventCalendar(winter)).toMatchObject({ start: "20270116T020000Z", end: "20270116T050000Z" });

    const california = ev({ date: "2027-01-15", endDate: null, timezone: "", state: "CA", city: "Los Angeles", startTime: "8:00 PM", endTime: "10:00 PM" });
    expect(eventCalendar(california)).toMatchObject({ start: "20270116T040000Z", end: "20270116T060000Z", timeZone: "America/Los_Angeles" });
    expect(eventTimeZone(ev({ timezone: "", state: "TX", city: "El Paso" }))).toBe("America/Denver");
    expect(eventTimeZone(ev({ timezone: "America/Phoenix", state: "AZ" }))).toBe("America/Phoenix");
  });

  it("handles overnight events and multi-day events without an end time", () => {
    const nye = ev({ date: "2026-12-31", endDate: null, startTime: "9:00 PM", endTime: "1:00 AM" });
    expect(eventCalendar(nye)).toMatchObject({ start: "20270101T030000Z", end: "20270101T070000Z" });
    const multi = ev({ date: "2027-04-02", endDate: "2027-04-04", endTime: null });
    expect(eventCalendar(multi)).toMatchObject({ start: "20270403T003000Z", end: "20270405T033000Z" });
  });

  it("creates all-day entries with exclusive end dates when there is no start time", () => {
    const single = ev({ date: "2027-12-31", endDate: null, startTime: null, endTime: null });
    expect(new URL(googleCalendarUrl(single)!).searchParams.get("dates")).toBe("20271231/20280101");
    expect(eventIcs(single)).toContain("DTSTART;VALUE=DATE:20271231\r\nDTEND;VALUE=DATE:20280101\r\n");
    const multi = ev({ date: "2027-04-02", endDate: "2027-04-04", startTime: null });
    expect(eventCalendar(multi)).toMatchObject({ allDay: true, start: "20270402", end: "20270405" });
  });
});

describe("nearby events", () => {
  const austin = { lat: 30.2672, lng: -97.7431 };
  const sanAntonio = { lat: 29.4241, lng: -98.4936 };

  it("calculates haversine distances and filters by radius", () => {
    expect(haversineMiles(austin, austin)).toBe(0);
    expect(haversineMiles(austin, sanAntonio)).toBeGreaterThan(73);
    expect(haversineMiles(austin, sanAntonio)).toBeLessThan(75);
    expect(haversineMiles({ lat: 0, lng: 1 }, { lat: 1, lng: 1 })).toBeCloseTo(69.09, 1);
    expect(haversineMiles(austin, { lat: null, lng: null })).toBe(Infinity);
    const near = ev({ id: "near", lat: austin.lat + 0.1, lng: austin.lng });
    const far = ev({ id: "far", ...sanAntonio });
    const boundary = ev({ id: "boundary", lat: austin.lat + 29.9 / 69.09, lng: austin.lng });
    expect(eventsWithinMiles(austin, [near, far, boundary], 30).map((x) => x.event.id)).toEqual(["near", "boundary"]);
  });

  const now = new Date("2030-03-01T18:00:00Z");
  const near = (id: string, date: string, patch: Partial<SpecialEvent> = {}) =>
    ev({ id, title: id, date, endDate: null, ...patch });

  it("lists the next six upcoming events within 30 miles, excluding current and past events", () => {
    const events = [
      base,
      near("past", "2030-02-28"),
      near("far", "2030-03-01", { city: "Austin", ...austin }),
      near("cross-state", "2030-03-02", { state: "OK" }),
      ...[3, 4, 5, 6, 7, 8].map((d) => near("n" + d, "2030-03-0" + d)),
    ].reverse();
    const result = selectNearbyEvents(base, events, now);
    expect(result.fallback).toBe(false);
    expect(result.items.map((x) => x.event.id)).toEqual(["cross-state", "n3", "n4", "n5", "n6", "n7"]);
  });

  it("falls back to same-state events when fewer than three are nearby", () => {
    const result = selectNearbyEvents(base, [
      base,
      near("near", "2030-03-03"),
      near("past-tx", "2030-02-01", austin),
      near("austin", "2030-03-02", { city: "Austin", ...austin }),
      near("other-state", "2030-03-02", { state: "CA", lat: 34, lng: -118 }),
    ], now);
    expect(result.fallback).toBe(true);
    expect(result.items.map((x) => x.event.id)).toEqual(["austin", "near"]);
  });

  it("renders sharing, calendar actions, and nearby events on past event pages", () => {
    const html = renderEventDetailHtml(ev({ id: "old", date: "2020-01-01", endDate: null }), {
      past: true, venue: null, now,
      otherEvents: [near("next", "2030-03-02", { title: "Next <Dance>", city: "New Braunfels", lat: 29.703 })],
    });
    expect(html).toContain("More swing events near San Antonio");
    expect(html).toContain('href="/events/next"');
    expect(html).toContain("Next &lt;Dance&gt;");
    expect(html).toContain("New Braunfels, TX");
    expect(html).toContain("17 mi away");
    expect(html).toContain('data-share-url="https://swingdancespot.com/events/old"');
    expect(html).toContain('href="/events/old.ics"');
    expect(html).toContain('aria-label="Share Alamo Stomp 2027"');
  });
});

describe("event calendar route", () => {
  const db = new DatabaseSync(":memory:");
  db.exec("CREATE TABLE special_events (id TEXT PRIMARY KEY, data TEXT NOT NULL, date TEXT NOT NULL, end_date TEXT, state TEXT NOT NULL, venue_id TEXT)");
  for (const e of [base, { ...base, id: "another-event", title: "Another Dance" }]) {
    db.prepare("INSERT INTO special_events (id, data, date, end_date, state, venue_id) VALUES (?, ?, ?, ?, ?, ?)")
      .run(e.id, JSON.stringify(e), e.date, e.endDate, e.state, e.venueId);
  }
  const prepare = (sql: string, params: SQLInputValue[] = []): unknown => ({
    bind: (...values: SQLInputValue[]) => prepare(sql, values),
    first: async () => db.prepare(sql).get(...params) ?? null,
    all: async () => ({ results: db.prepare(sql).all(...params) }),
  });
  const env = { DB: { prepare } as unknown as D1Database } as WorkerEnv;
  const app = createWorkerApp({ geocoder: null });
  afterAll(() => db.close());

  it("serves the .ics file and returns 404 for unknown events", async () => {
    const res = await app.fetch(new Request("https://swingdancespot.com/events/" + base.id + ".ics"), env);
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/calendar; charset=utf-8");
    expect(await res.text()).toContain("SUMMARY:Alamo Stomp 2027");
    const missing = await app.fetch(new Request("https://swingdancespot.com/events/unknown.ics"), env);
    expect(missing.status).toBe(404);

    const page = await app.fetch(new Request("https://swingdancespot.com/events/" + base.id), env);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("calendar.google.com/calendar/render");
    expect(html).toContain('href="/events/another-event"');
  });
});
