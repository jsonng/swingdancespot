import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../server/app";
import { openDatabase } from "../server/db";
import { createStore } from "../server/store";
import { renderEventsPageHtml, renderSitemapXml, renderSitemapXmlFromLocations } from "../worker/seo";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "swingmap-events-"));
let n = 0;

function makeApp() {
  const file = path.join(tmp, "e" + n++ + ".db");
  const db = openDatabase(file);
  const store = createStore(db);
  return { file, db, store, app: createApp({ store }) };
}

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("special events API & SEO", () => {
  it("lists all 210 seeded special events (42 NYE 2026 + 27 Wave 10 + CT, AL, NE, KS, ID, AR, ME, WV, RI holiday events + 42 Glenn Miller 2027 stops + 8 SF Bay Area & LA 2027 backfill events + 13 NYC, Chicago, Minneapolis, Dallas & Fort Lauderdale 2027 backfill events + 14 Nashville & Philadelphia 2027 backfill events + 9 Boston 2027 backfill events + 21 Austin, San Luis Obispo, Florida & Chicago 2027 events + Alamo Stomp 2027 + 3 Orlando NYE 2026 events + 2 Chicago 2027 festivals + Houston Lindyfest 2027 + San Antonio Lamplighters 2027) with state and tag filters", async () => {
    const { db, app } = makeApp();
    try {
      const all = await request(app).get("/api/events?includePast=1").expect(200);
      expect(all.body.events).toHaveLength(210);
      expect(all.body.events.some((e: { id: string }) => /swing-?46/i.test(e.id))).toBe(false);

      const counts: Record<string, number> = {};
      let linked = 0;
      for (const e of all.body.events) {
        counts[e.state] = (counts[e.state] || 0) + 1;
        if (e.venueId) linked++;
      }
      expect(counts).toEqual({ TX: 23, CA: 24, FL: 34, SC: 12, IL: 16, IA: 8, NJ: 5, AL: 4, NE: 4, CT: 3, NY: 5, MN: 7, TN: 8, WI: 5, MO: 2, NC: 2, VT: 2, PA: 11, ID: 4, IN: 2, KS: 2, MA: 9, GA: 1, MS: 1, AR: 5, NH: 1, MI: 1, VA: 1, MD: 1, CO: 1, RI: 3, ME: 2, WV: 1 });
      expect(linked).toBe(55);

      const tx = await request(app).get("/api/events?state=tx&includePast=1").expect(200);
      expect(tx.body.events).toHaveLength(23);
      expect(tx.body.events.every((e: { state: string }) => e.state === "TX")).toBe(true);

      const nyeEve = await request(app).get("/api/events?tag=nye-eve").expect(200);
      expect(nyeEve.body.events.length).toBeGreaterThan(0);
      expect(nyeEve.body.events.every((e: { tags: string[] }) => e.tags.includes("nye-eve"))).toBe(true);

      const stats = await request(app).get("/api/stats").expect(200);
      const visible = db.prepare("SELECT COUNT(*) AS n FROM special_events WHERE COALESCE(end_date, date) >= date('now', '-1 day')").get() as { n: number };
      expect(stats.body.specialEventCount).toBe(visible.n);
    } finally {
      db.close();
    }
  });

  it("includes the corrected Green Mill NYE note for Alan Gresik Swing Orchestra", async () => {
    const { db, app } = makeApp();
    try {
      const res = await request(app).get("/api/bands/alan-gresik-swing-orchestra").expect(200);
      const notes = res.body.band.gigs[0]?.notes ?? "";
      expect(notes).toContain("Battle of the Saxes");
      expect(notes).not.toContain("including NYE Dec 31");
    } finally {
      db.close();
    }
  });

  it("renders SSR /events HTML with canonical, OG, and DanceEvent JSON-LD", () => {
    const { db, store } = makeApp();
    try {
      const events = store.listSpecialEvents();
      const html = renderEventsPageHtml(events);
      expect(html).toContain('<link rel="canonical" href="https://swingdancespot.com/events" />');
      expect(html).toContain('property="og:url" content="https://swingdancespot.com/events"');
      expect(html).toContain('"@type":"DanceEvent"');
      expect(html).toContain("New Year&#39;s Eve");
      expect(html).toContain("Liberty Hill Athletics");
    } finally {
      db.close();
    }
  });

  it("includes https://swingdancespot.com/events in sitemap.xml", () => {
    const { db, store } = makeApp();
    try {
      const xml1 = renderSitemapXml(store.listVenues(null), store.listBands({ q: null, metro: null, style: null, state: null }));
      expect(xml1).toContain("<loc>https://swingdancespot.com/events</loc>");

      const xml2 = renderSitemapXmlFromLocations([{ state: "TX", city: "Austin", venueCount: 10 }]);
      expect(xml2).toContain("<loc>https://swingdancespot.com/events</loc>");
    } finally {
      db.close();
    }
  });
});

import type { SpecialEvent } from "../shared/types";
import { eventBadgeLabel, eventMatchesQuickTag, visibleQuickTags } from "../src/components/SpecialEventsList";

function makeEvent(overrides: Partial<SpecialEvent> & { id: string }): SpecialEvent {
  return {
    title: "Test Event",
    eventType: "holiday_dance",
    organizer: "Org",
    venueName: "Hall",
    venueId: null,
    city: "Austin",
    metro: "Austin",
    state: "TX",
    address: "1 Main St",
    lat: 30.27,
    lng: -97.74,
    date: "2026-12-31",
    endDate: null,
    lessonTime: null,
    startTime: "8:00 PM",
    endTime: null,
    timezone: "America/Chicago",
    styles: ["Lindy Hop"],
    musicType: "dj",
    liveBand: null,
    coverCharge: null,
    ageLimit: null,
    ticketUrl: null,
    website: null,
    description: null,
    tags: [],
    lastVerified: "2026-12-21",
    ...overrides,
  };
}

describe("data-driven, year-agnostic NYE quick tags & SEO", () => {
  it("eventMatchesQuickTag handles all, live-band, and plain tags", () => {
    const dj = makeEvent({ id: "a", tags: ["community-center"] });
    const bandByMusic = makeEvent({ id: "b", musicType: "live_band" });
    const bandByName = makeEvent({ id: "c", liveBand: "Some Orchestra" });
    expect(eventMatchesQuickTag(dj, "all")).toBe(true);
    expect(eventMatchesQuickTag(dj, "community-center")).toBe(true);
    expect(eventMatchesQuickTag(dj, "live-band")).toBe(false);
    expect(eventMatchesQuickTag(bandByMusic, "live-band")).toBe(true);
    expect(eventMatchesQuickTag(bandByName, "live-band")).toBe(true);
  });

  it("visibleQuickTags shows nye-2026 and nye-eve when matching events exist", () => {
    const events = [
      makeEvent({ id: "1", tags: ["nye-2026", "live-band"], musicType: "live_band" }),
      makeEvent({ id: "2", tags: ["nye-2026", "nye-eve", "community-center"], date: "2026-12-30" }),
    ];
    const keys = visibleQuickTags(events).map((t) => t.key);
    expect(keys).toEqual(["all", "nye-2026", "live-band", "community-center", "nye-eve"]);
    expect(visibleQuickTags(events)[1]).toEqual({ key: "nye-2026", label: "NYE 2026" });
  });

  it("visibleQuickTags omits seasonal and category tags when no event matches", () => {
    const events = [makeEvent({ id: "1", tags: ["workshop"], eventType: "workshop", date: "2027-03-06" })];
    const keys = visibleQuickTags(events).map((t) => t.key);
    expect(keys).toEqual(["all"]);
    expect(keys).not.toContain("nye-2026");
    expect(keys).not.toContain("nye-eve");
    expect(keys).not.toContain("community-center");
    expect(keys).not.toContain("live-band");
    expect(visibleQuickTags([]).map((t) => t.key)).toEqual(["all"]);
  });

  it("a future nye-2027 event produces the NYE 2027 chip and badge", () => {
    const e2027 = makeEvent({ id: "n27", tags: ["nye-2027"], date: "2027-12-31" });
    const e2028 = makeEvent({ id: "n28", tags: ["nye-2028"], date: "2028-12-31" });
    const tags = visibleQuickTags([e2028, e2027]);
    expect(tags).toContainEqual({ key: "nye-2027", label: "NYE 2027" });
    expect(tags.map((t) => t.key)).toEqual(["all", "nye-2027", "nye-2028"]);
    expect(eventBadgeLabel(e2027)).toBe("NYE · Dec 31");
    expect(eventBadgeLabel(makeEvent({ id: "x", tags: [], eventType: "festival" }))).toBe("Festival · Dec 31");
  });

  it("renderEventsPageHtml uses the active NYE year, or evergreen copy when none", () => {
    const html2026 = renderEventsPageHtml([makeEvent({ id: "a", tags: ["nye-2026"] })]);
    expect(html2026).toContain("<title>Swing Dance Events &amp; NYE 2026 Parties — 1 Across the USA</title>");
    expect(html2026).toContain("NYE 2026");
    expect(html2026).toContain("NYE · Dec 31");

    const html2027 = renderEventsPageHtml([
      makeEvent({ id: "b", tags: ["nye-2027"], date: "2027-12-31" }),
    ]);
    expect(html2027).toContain("NYE 2027");
    expect(html2027).toContain("New Year's Eve 2027 swing parties");
    expect(html2027).toContain("New Year's Eve 2027 balls");
    expect(html2027).toContain("NYE · Dec 31");
    expect(html2027).not.toContain("NYE 2026");

    const htmlNone = renderEventsPageHtml([
      makeEvent({ id: "c", tags: ["festival"], eventType: "festival", date: "2027-04-10" }),
    ]);
    const title = htmlNone.match(/<title>([^<]*)<\/title>/)?.[1] ?? "";
    const desc = htmlNone.match(/<meta name="description" content="([^"]*)"/)?.[1] ?? "";
    const lead = htmlNone.match(/<p class="lead">([^<]*)<\/p>/)?.[1] ?? "";
    expect(title).toBe("Special Swing Dance Events, Festivals &amp; Balls — 1 in the USA");
    for (const part of [title, desc, lead]) {
      expect(part.length).toBeGreaterThan(0);
      expect(part).not.toContain("NYE");
      expect(part).not.toContain("New Year");
    }
    expect(htmlNone).toContain("Festival · Apr 10");
  });
});
