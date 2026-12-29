import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { D1Database, D1PreparedStatement, D1Result } from "@cloudflare/workers-types";
import { beforeAll, describe, expect, it } from "vitest";
import { citySlug } from "../worker/seo";
import { createWorkerApp, type WorkerEnv } from "../worker/index";

/**
 * Minimal D1Database adapter backed by Node's built-in SQLite (DatabaseSync),
 * allowing Worker routes to be tested end-to-end against migrations/0001_schema.sql
 * and migrations/0002_seed.sql.
 */
function createSqliteD1Adapter(db: DatabaseSync): D1Database {
  function makeStatement(sql: string, params: SQLInputValue[] = []): D1PreparedStatement {
    const stmt = {
      bind(...values: unknown[]) {
        return makeStatement(sql, values as SQLInputValue[]);
      },
      async first<T = unknown>(colName?: string): Promise<T | null> {
        const row = db.prepare(sql).get(...params) as Record<string, unknown> | undefined;
        if (!row) return null;
        if (colName) return (row[colName] as T) ?? null;
        return row as T;
      },
      async all<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const results = db.prepare(sql).all(...params) as T[];
        return {
          results,
          success: true,
          meta: {
            duration: 0,
            size_after: 0,
            rows_read: results.length,
            rows_written: 0,
            last_row_id: 0,
            changed_db: false,
            changes: 0,
          },
        };
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const info = db.prepare(sql).run(...params);
        return {
          results: [],
          success: true,
          meta: {
            duration: 0,
            size_after: 0,
            rows_read: 0,
            rows_written: Number(info.changes),
            last_row_id: Number(info.lastInsertRowid ?? 0),
            changed_db: Number(info.changes) > 0,
            changes: Number(info.changes),
          },
        };
      },
      async raw<T = unknown[]>(): Promise<T[]> {
        const rows = db.prepare(sql).all(...params) as Record<string, unknown>[];
        return rows.map((r) => Object.values(r) as unknown as T);
      },
    };
    return stmt as unknown as D1PreparedStatement;
  }

  return {
    prepare: (query: string) => makeStatement(query),
    async dump(): Promise<ArrayBuffer> {
      return new ArrayBuffer(0);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]): Promise<D1Result<T>[]> {
      const out: D1Result<T>[] = [];
      for (const s of statements) out.push(await s.all<T>());
      return out;
    },
    async exec(query: string) {
      db.exec(query);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;
}

const ROOT = path.resolve(import.meta.dirname, "..");

let sqlite: DatabaseSync;
let env: WorkerEnv;
const app = createWorkerApp({ geocoder: null });

beforeAll(() => {
  sqlite = new DatabaseSync(":memory:");
  const schemaSql = fs.readFileSync(path.join(ROOT, "migrations", "0001_schema.sql"), "utf8");
  const seedSql = fs.readFileSync(path.join(ROOT, "migrations", "0002_seed.sql"), "utf8");
  sqlite.exec(schemaSql);
  sqlite.exec(seedSql);
  env = {
    DB: createSqliteD1Adapter(sqlite),
    REQUIRE_ADMIN_PASSCODE: "false",
    SWINGMAP_DISABLE_GEOCODE: "1",
  };
});

async function req(urlPath: string, init?: RequestInit, origin = "https://swingdancespot.com") {
  const request = new Request(`${origin}${urlPath}`, init);
  return app.fetch(request, env);
}

function extractJsonLdBlocks(html: string): unknown[] {
  const matches = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
  return matches.map((m) => JSON.parse(m[1]));
}

describe("Cloudflare Worker API (D1)", () => {
  it("GET /api/health returns approved venue count (723)", async () => {
    const res = await req("/api/health");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; venues: number; pendingSubmissions: number };
    expect(body.ok).toBe(true);
    expect(body.venues).toBe(723);
    expect(body.pendingSubmissions).toBe(0);
  });

  it("GET /api/venues returns all 723 venues and supports state filtering", async () => {
    const allRes = await req("/api/venues");
    expect(allRes.status).toBe(200);
    expect(allRes.headers.get("cache-control")).toContain("public");
    const allBody = (await allRes.json()) as { venues: { id: string; state: string; bands: unknown[] }[] };
    expect(allBody.venues.length).toBe(723);

    const txRes = await req("/api/venues?state=TX");
    expect(txRes.status).toBe(200);
    const txBody = (await txRes.json()) as { venues: { state: string }[] };
    expect(txBody.venues.length).toBe(72);
    expect(txBody.venues.every((v) => v.state === "TX")).toBe(true);
  });

  it("GET /api/bands returns all 250 bands and 369 gigs", async () => {
    const res = await req("/api/bands");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { bands: { id: string; gigs: unknown[] }[] };
    expect(body.bands.length).toBe(250);
    const totalGigs = body.bands.reduce((sum, b) => sum + b.gigs.length, 0);
    expect(totalGigs).toBe(369);
  });

  it("GET /api/stats returns nationwide stats with all 41 states + DC", async () => {
    const res = await req("/api/stats");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      summary: { venues: number; bands: number; states: number };
      states: { key: string }[];
    };
    expect(body.summary.venues).toBe(723);
    expect(body.summary.bands).toBe(250);
    expect(body.summary.states).toBe(41);
    expect(body.states.length).toBe(41);
  });

  it("GET /api/regions returns 41 jurisdictions and 723 totalVenues", async () => {
    const res = await req("/api/regions");
    expect(res.status).toBe(200);
    const body = (await res.json()) as { totalVenues: number; states: { code: string }[] };
    expect(body.totalVenues).toBe(723);
    expect(body.states.length).toBe(41);
  });
});

describe("Cloudflare Worker SEO, Sitemap, Robots & Redirects", () => {
  it("301-redirects www.swingdancespot.com to https://swingdancespot.com", async () => {
    const res = await req("/states/texas?ref=share", undefined, "https://www.swingdancespot.com");
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://swingdancespot.com/states/texas?ref=share");
  });

  it("GET /robots.txt allows public pages, disallows /admin and /api/, and links sitemap", async () => {
    const res = await req("/robots.txt");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/plain");
    const text = await res.text();
    expect(text).toContain("User-agent: *");
    expect(text).toContain("Allow: /states/");
    expect(text).toContain("Allow: /cities/");
    expect(text).toContain("Disallow: /admin");
    expect(text).toContain("Disallow: /api/");
    expect(text).toContain("Sitemap: https://swingdancespot.com/sitemap.xml");
  });

  it("GET /sitemap.xml returns valid XML with root, stats, states, all 35 states+DC, and cities", async () => {
    const res = await req("/sitemap.xml");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("application/xml");
    expect(res.headers.get("cache-control")).toContain("max-age=3600");
    const xml = await res.text();
    expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
    expect(xml).toContain("<loc>https://swingdancespot.com/</loc>");
    expect(xml).toContain("<loc>https://swingdancespot.com/stats</loc>");
    expect(xml).toContain("<loc>https://swingdancespot.com/states</loc>");
    expect(xml).toContain("<loc>https://swingdancespot.com/states/texas</loc>");
    expect(xml).toContain("<loc>https://swingdancespot.com/states/district-of-columbia</loc>");
    expect(xml).toContain("<loc>https://swingdancespot.com/cities/austin-tx</loc>");
    expect(xml).toContain("<loc>https://swingdancespot.com/cities/chicago-il</loc>");
    expect(xml).toContain("<loc>https://swingdancespot.com/cities/new-york-ny</loc>");

    const stateLocs = xml.match(/<loc>https:\/\/swingdancespot\.com\/states\/[^<]+<\/loc>/g) ?? [];
    const cityLocs = xml.match(/<loc>https:\/\/swingdancespot\.com\/cities\/[^<]+<\/loc>/g) ?? [];
    expect(stateLocs.length).toBe(41);
    expect(cityLocs.length).toBeGreaterThanOrEqual(250);
  });

  it("GET /states renders the states directory with canonical tag and valid JSON-LD", async () => {
    const res = await req("/states");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<link rel="canonical" href="https://swingdancespot.com/states" />');
    expect(html).toContain("Swing Dancing Across the USA");
    expect(html).toContain("/states/texas");
    expect(html).toContain("/states/district-of-columbia");
    const ld = extractJsonLdBlocks(html);
    expect(ld.length).toBeGreaterThanOrEqual(1);
    expect((ld[0] as { "@type": string; numberOfItems: number })["@type"]).toBe("ItemList");
    expect((ld[0] as { numberOfItems: number }).numberOfItems).toBe(41);
  });

  it("GET /states/tx 301-redirects to /states/texas", async () => {
    const res = await req("/states/tx");
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("/states/texas");
  });

  it("GET /states/texas renders SEO metadata, canonical URL, venues, bands, and valid JSON-LD", async () => {
    const res = await req("/states/texas");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("<title>Swing Dancing in Texas — 72 Venues, Live Bands &amp; Socials</title>");
    expect(html).toContain('<link rel="canonical" href="https://swingdancespot.com/states/texas" />');
    expect(html).toContain('property="og:url" content="https://swingdancespot.com/states/texas"');
    expect(html).toContain('href="/?state=TX"');
    expect(html).toContain("/cities/austin-tx");
    const ld = extractJsonLdBlocks(html);
    expect(ld.length).toBeGreaterThanOrEqual(2);
    const types = ld.map((b) => (b as { "@type": string })["@type"]);
    expect(types).toContain("BreadcrumbList");
    expect(types).toContain("ItemList");
  });

  it("GET /cities/austin-tx renders SEO metadata, canonical URL, breadcrumb, and valid JSON-LD", async () => {
    const res = await req("/cities/austin-tx");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('<link rel="canonical" href="https://swingdancespot.com/cities/austin-tx" />');
    expect(html).toContain("Swing Dancing in Austin, TX");
    expect(html).toContain('href="/states/texas"');
    const ld = extractJsonLdBlocks(html);
    expect(ld.length).toBeGreaterThanOrEqual(2);
    const venueList = ld.find((b) => (b as { name?: string }).name?.includes("Swing Dancing Venues in Austin, TX")) as {
      "@type": string;
      numberOfItems: number;
    };
    expect(venueList).toBeDefined();
    expect(venueList["@type"]).toBe("ItemList");
    expect(venueList.numberOfItems).toBeGreaterThan(0);
  });

  it("GET /states/unknown-state returns 404 HTML", async () => {
    const res = await req("/states/atlantis");
    expect(res.status).toBe(404);
    expect(res.headers.get("content-type")).toContain("text/html");
  });

  it("redirects http://swingdancespot.com to https://swingdancespot.com with 301", async () => {
    const res = await req("/states/texas?ref=http", undefined, "http://swingdancespot.com");
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://swingdancespot.com/states/texas?ref=http");
  });

  it("301-redirects trailing slashes on /states/:slug/, /cities/:slug/, and /stats/", async () => {
    const r1 = await req("/states/texas/");
    expect(r1.status).toBe(301);
    expect(r1.headers.get("location")).toBe("/states/texas");

    const r2 = await req("/cities/austin-tx/");
    expect(r2.status).toBe(301);
    expect(r2.headers.get("location")).toBe("/cities/austin-tx");

    const r3 = await req("/stats/");
    expect(r3.status).toBe(301);
    expect(r3.headers.get("location")).toBe("/stats");
  });

  it("injects distinct SSR canonical, OpenGraph, and JSON-LD tags on / and /stats", async () => {
    const baseHtml = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
    const mockEnv: WorkerEnv = {
      ...env,
      ASSETS: {
        async fetch() {
          return new Response(baseHtml, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
        },
      },
    };

    const homeRes = await app.fetch(new Request("https://swingdancespot.com/"), mockEnv);
    expect(homeRes.status).toBe(200);
    const homeHtml = await homeRes.text();
    expect(homeHtml).toContain('<link rel="canonical" href="https://swingdancespot.com/" />');
    expect(homeHtml).toContain('property="og:url" content="https://swingdancespot.com/"');
    const homeLd = extractJsonLdBlocks(homeHtml);
    expect(homeLd.length).toBe(1);
    const homeGraph = (homeLd[0] as { "@graph": { "@type": string }[] })["@graph"];
    expect(homeGraph.map((n) => n["@type"])).toEqual(["WebSite", "Organization"]);

    const statsRes = await app.fetch(new Request("https://swingdancespot.com/stats"), mockEnv);
    expect(statsRes.status).toBe(200);
    const statsHtml = await statsRes.text();
    expect(statsHtml).toContain('<link rel="canonical" href="https://swingdancespot.com/stats" />');
    expect(statsHtml).toContain('property="og:url" content="https://swingdancespot.com/stats"');
    expect(statsHtml).toContain("Swing Dance Scene Rankings");
    const statsLd = extractJsonLdBlocks(statsHtml);
    expect(statsLd.length).toBe(1);
    expect((statsLd[0] as { "@type": string })["@type"]).toBe("CollectionPage");
  });
});

describe("Cloudflare Worker event structured data", () => {
  function collect(value: unknown, out: Record<string, unknown>[] = []): Record<string, unknown>[] {
    if (Array.isArray(value)) value.forEach((v) => collect(v, out));
    else if (value && typeof value === "object") {
      const obj = value as Record<string, unknown>;
      if (obj["@type"] === "DanceEvent") out.push(obj);
      Object.values(obj).forEach((v) => collect(v, out));
    }
    return out;
  }
  async function load(url: string) {
    const res = await req(url);
    expect(res.status).toBe(200);
    return collect(extractJsonLdBlocks(await res.text()));
  }

  it("serves enriched event data from D1 on listing, detail, city and state pages", async () => {
    const row = sqlite.prepare("SELECT data FROM venues WHERE moderation_status = 'approved' AND state = 'ME' LIMIT 1").get() as { data: string } | undefined;
    const bandRow = sqlite.prepare("SELECT id, data FROM bands WHERE state = 'MA' LIMIT 1").get() as { id: string; data: string };
    const away = row ? JSON.parse(row.data) : null;
    expect(away).not.toBeNull();
    const gig = {
      venueId: away.id, venueName: "Structured Data Test Venue", city: away.city,
      frequency: "one-off", dayOfWeek: "Friday", startTime: "20:00", endTime: "23:00",
      scheduleText: "December 31, 2027", cover: "$12", notes: null,
    };
    const band = { ...JSON.parse(bandRow.data), website: "https://performer.example.com/" };
    const home = sqlite.prepare("SELECT data FROM venues WHERE moderation_status = 'approved' AND state = 'MA' LIMIT 1").get() as { data: string };
    const homeVenue = JSON.parse(home.data);
    const localGig = { ...gig, venueId: homeVenue.id, venueName: "Local Structured Data Test Venue", city: homeVenue.city };

    const eventRow = sqlite.prepare("SELECT data FROM special_events LIMIT 1").get() as { data: string };
    const e = {
      ...JSON.parse(eventRow.data), id: "structured-data-test-event", date: "2027-12-31", endDate: null,
      startTime: "8:00 PM", endTime: null, liveBand: band.name, coverCharge: "Free",
    };
    sqlite.prepare("UPDATE bands SET data = ? WHERE id = ?").run(JSON.stringify(band), bandRow.id);
    const ins = sqlite.prepare("INSERT INTO band_gigs (band_id, venue_id, sort_order, data) VALUES (?, ?, -100, ?)");
    const ids = [ins.run(bandRow.id, gig.venueId, JSON.stringify(gig)), ins.run(bandRow.id, localGig.venueId, JSON.stringify(localGig))]
      .map((r) => r.lastInsertRowid);
    sqlite.prepare("INSERT INTO special_events (id, data, date, end_date, state, venue_id) VALUES (?, ?, ?, NULL, ?, NULL)")
      .run(e.id, JSON.stringify(e), e.date, e.state);
    try {
      const list = (await load("/events")).find((x) => String(x.url).endsWith("/" + e.id));
      expect(list).toMatchObject({
        endDate: "2027-12-31",
        image: ["https://swingdancespot.com/icon-512.png"],
        performer: { name: band.name, url: "https://performer.example.com/" },
        offers: { price: "0", priceCurrency: "USD" },
      });
      const detail = await load("/events/" + e.id);
      expect(detail[0]).toMatchObject({ endDate: "2027-12-31", offers: { price: "0" } });

      const state = await load("/states/massachusetts");
      const cross = state.find((x) => String(x.name).includes("Structured Data Test Venue") && !String(x.name).includes("Local Structured"));
      expect((cross?.location as { address: unknown }).address).toMatchObject({ addressRegion: "ME", addressLocality: away.city });

      const city = await load("/cities/" + citySlug(homeVenue.city, "MA"));
      const local = city.find((x) => String(x.name).includes("Local Structured Data Test Venue"));
      expect(local).toMatchObject({
        startDate: "2027-12-31T20:00:00-05:00",
        endDate: "2027-12-31T23:00:00-05:00",
        offers: { price: "12", priceCurrency: "USD" },
      });
    } finally {
      for (const id of ids) sqlite.prepare("DELETE FROM band_gigs WHERE id = ?").run(id);
      sqlite.prepare("UPDATE bands SET data = ? WHERE id = ?").run(bandRow.data, bandRow.id);
      sqlite.prepare("DELETE FROM special_events WHERE id = ?").run(e.id);
    }
  });
});
