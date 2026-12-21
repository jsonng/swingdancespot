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
  it("lists all 27 seeded NYE 2026 events with state and tag filters", async () => {
    const { db, app } = makeApp();
    try {
      const all = await request(app).get("/api/events").expect(200);
      expect(all.body.events).toHaveLength(27);

      const counts: Record<string, number> = {};
      let linked = 0;
      for (const e of all.body.events) {
        counts[e.state] = (counts[e.state] || 0) + 1;
        if (e.venueId) linked++;
      }
      expect(counts).toEqual({ TX: 7, CA: 11, NY: 3, NJ: 1, IL: 5 });
      expect(linked).toBe(9);

      const tx = await request(app).get("/api/events?state=tx").expect(200);
      expect(tx.body.events).toHaveLength(7);
      expect(tx.body.events.every((e: { state: string }) => e.state === "TX")).toBe(true);

      const nyeEve = await request(app).get("/api/events?tag=nye-eve").expect(200);
      expect(nyeEve.body.events.length).toBeGreaterThan(0);
      expect(nyeEve.body.events.every((e: { tags: string[] }) => e.tags.includes("nye-eve"))).toBe(true);

      const stats = await request(app).get("/api/stats").expect(200);
      expect(stats.body.specialEventCount).toBe(27);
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
