import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { D1Database, D1PreparedStatement, D1Result } from "@cloudflare/workers-types";
import { beforeAll, describe, expect, it } from "vitest";
import { createWorkerApp, type WorkerEnv } from "../worker/index";
import { BLOCKED_AI_CRAWLERS, renderRobotsTxt } from "../worker/seo";
import { isBotUserAgent } from "../shared/scene-views";
import { computeStats } from "../shared/stats";
import type { SpecialEvent } from "../shared/types";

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
        return { results, success: true, meta: { changes: 0 } } as unknown as D1Result<T>;
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const info = db.prepare(sql).run(...params);
        return { results: [], success: true, meta: { changes: Number(info.changes) } } as unknown as D1Result<T>;
      },
    };
    return stmt as unknown as D1PreparedStatement;
  }
  return {
    prepare: (query: string) => makeStatement(query),
    async batch(statements: D1PreparedStatement[]) {
      const out = [];
      for (const s of statements) out.push(await s.all());
      return out;
    },
    async exec(query: string) {
      db.exec(query);
      return { count: 1, duration: 0 };
    },
  } as unknown as D1Database;
}

const ROOT = path.resolve(import.meta.dirname, "..");
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

let sqlite: DatabaseSync;
let env: WorkerEnv;
const app = createWorkerApp({ geocoder: null });

function req(urlPath: string, init: RequestInit = {}, ip = "203.0.113.10") {
  const headers = new Headers(init.headers);
  if (!headers.has("user-agent")) headers.set("user-agent", BROWSER_UA);
  headers.set("cf-connecting-ip", ip);
  return app.fetch(new Request(`https://swingdancespot.com${urlPath}`, { ...init, headers }), env);
}

function hitCount(type?: string, key?: string): number {
  if (type && key) {
    return Number(
      (sqlite.prepare("SELECT COUNT(*) AS n FROM scene_view_hits WHERE target_type = ? AND target_key = ?").get(type, key) as { n: number }).n,
    );
  }
  return Number((sqlite.prepare("SELECT COUNT(*) AS n FROM scene_view_hits").get() as { n: number }).n);
}

beforeAll(() => {
  sqlite = new DatabaseSync(":memory:");
  sqlite.exec(fs.readFileSync(path.join(ROOT, "migrations", "0001_schema.sql"), "utf8"));
  sqlite.exec(fs.readFileSync(path.join(ROOT, "migrations", "0002_seed.sql"), "utf8"));
  sqlite.exec(fs.readFileSync(path.join(ROOT, "migrations", "0005_scene_views.sql"), "utf8"));
  env = { DB: createSqliteD1Adapter(sqlite), REQUIRE_ADMIN_PASSCODE: "false", SWINGMAP_DISABLE_GEOCODE: "1" };
});

describe("robots.txt AI-crawler blocking", () => {
  it("blocks aggressive AI crawlers and keeps search engines + sitemap allowed", async () => {
    const res = await req("/robots.txt");
    expect(res.status).toBe(200);
    const text = await res.text();
    for (const bot of [
      "GPTBot",
      "ChatGPT-User",
      "OAI-SearchBot",
      "ClaudeBot",
      "Claude-Web",
      "anthropic-ai",
      "Bytespider",
      "CCBot",
      "Amazonbot",
      "Google-Extended",
      "PerplexityBot",
      "Meta-ExternalAgent",
      "Diffbot",
      "Omgilibot",
      "FacebookBot",
    ]) {
      expect(BLOCKED_AI_CRAWLERS).toContain(bot);
      expect(text).toContain(`User-agent: ${bot}\nDisallow: /`);
    }
    for (const se of ["Googlebot", "Bingbot", "DuckDuckBot", "Applebot", "Slurp"]) {
      expect(text).not.toContain(`User-agent: ${se}`);
    }
    expect(text.startsWith("User-agent: *\nAllow: /")).toBe(true);
    expect(text).toContain("Disallow: /admin");
    expect(text).toContain("Disallow: /api/");
    expect(text).toContain("Sitemap: https://swingdancespot.com/sitemap.xml");
    expect(renderRobotsTxt()).toBe(text);
  });
});

describe("30-day state & city view tracking", () => {
  it("flags known bots and tools but not normal browsers", () => {
    for (const ua of [
      "Googlebot/2.1",
      "Mozilla/5.0 (compatible; bingbot/2.0)",
      "curl/8.0",
      "Wget/1.21",
      "python-requests/2.31",
      "HeadlessChrome/120",
      "GPTBot/1.0",
      "ClaudeBot/1.0",
      "Bytespider",
      "CCBot/2.0",
      "Amazonbot/0.1",
      "Chrome-Lighthouse",
      "Something spider",
      "",
    ]) {
      expect(isBotUserAgent(ua), ua).toBe(true);
    }
    expect(isBotUserAgent(BROWSER_UA)).toBe(false);
    expect(isBotUserAgent("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Safari/604.1")).toBe(false);
  });

  it("counts SSR state and city page hits once per visitor per hour", async () => {
    expect((await req("/states/texas", {}, "198.51.100.1")).status).toBe(200);
    expect(hitCount("state", "TX")).toBe(1);
    // reload within the hour: deduped
    await req("/states/texas", {}, "198.51.100.1");
    expect(hitCount("state", "TX")).toBe(1);
    // different visitor
    await req("/states/texas", {}, "198.51.100.2");
    expect(hitCount("state", "TX")).toBe(2);

    expect((await req("/cities/austin-tx", {}, "198.51.100.1")).status).toBe(200);
    expect(hitCount("city", "austin-tx")).toBe(1);
    await req("/cities/austin-tx", {}, "198.51.100.1");
    expect(hitCount("city", "austin-tx")).toBe(1);
  });

  it("ignores bot user agents and 404 pages", async () => {
    const before = hitCount();
    await req("/states/california", { headers: { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1)" } }, "198.51.100.50");
    await req("/cities/austin-tx", { headers: { "user-agent": "curl/8.5.0" } }, "198.51.100.51");
    await req("/states/not-a-state", {}, "198.51.100.52");
    expect(hitCount()).toBe(before);
  });

  it("counts the same visitor again in a later hour bucket", async () => {
    const before = hitCount("state", "TX");
    sqlite
      .prepare("UPDATE scene_view_hits SET hour_bucket = hour_bucket - 1 WHERE target_type = 'state' AND target_key = 'TX'")
      .run();
    await req("/states/texas", {}, "198.51.100.1");
    expect(hitCount("state", "TX")).toBe(before + 1);
  });

  it("records main-map filter selections via POST /api/stats/view and validates keys", async () => {
    const post = (body: unknown, ua = BROWSER_UA, ip = "198.51.100.77") =>
      req(
        "/api/stats/view",
        { method: "POST", headers: { "content-type": "application/json", "user-agent": ua }, body: JSON.stringify(body) },
        ip,
      );
    const beforeState = hitCount("state", "CA");
    expect((await post({ type: "state", key: "CA" })).status).toBe(202);
    expect(hitCount("state", "CA")).toBe(beforeState + 1);
    await post({ type: "state", key: "california" }); // same visitor, same hour, slug form
    expect(hitCount("state", "CA")).toBe(beforeState + 1);

    expect((await post({ type: "city", key: "dallas-fort-worth-tx" })).status).toBe(202);
    expect(hitCount("city", "dallas-fort-worth-tx")).toBe(1);

    await post({ type: "state", key: "TX" }, "python-requests/2.31", "198.51.100.78");
    const txBefore = hitCount("state", "TX");
    await post({ type: "state", key: "TX" }, "GPTBot/1.0", "198.51.100.79");
    expect(hitCount("state", "TX")).toBe(txBefore);

    expect((await post({ type: "state", key: "ZZ" })).status).toBe(400);
    expect((await post({ type: "city", key: "nowhere-zz" })).status).toBe(400);
    expect((await post({ type: "venue", key: "austin-tx" })).status).toBe(400);
    expect((await post({ type: "city", key: "<script>" })).status).toBe(400);
  });

  it("stores only a salted hash, never the raw IP or User-Agent", () => {
    const rows = sqlite.prepare("SELECT visitor_hash FROM scene_view_hits").all() as { visitor_hash: string }[];
    expect(rows.length).toBeGreaterThan(0);
    for (const r of rows) {
      expect(r.visitor_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(r.visitor_hash).not.toContain("198.51");
    }
  });

  it("reports a rolling 30-day window and excludes older hits", async () => {
    sqlite
      .prepare(
        "INSERT INTO scene_view_hits (visitor_hash, target_type, target_key, hour_bucket, viewed_on) VALUES ('old', 'state', 'OH', 1, date('now', '-31 days'))",
      )
      .run();
    sqlite
      .prepare(
        "INSERT INTO scene_view_hits (visitor_hash, target_type, target_key, hour_bucket, viewed_on) VALUES ('edge', 'state', 'OH', 2, date('now', '-29 days'))",
      )
      .run();
    const res = await req("/api/stats/views");
    expect(res.status).toBe(200);
    const data = (await res.json()) as {
      windowDays: number;
      states: { key: string; views: number; label: string }[];
      cities: { key: string; views: number; label: string }[];
    };
    expect(data.windowDays).toBe(30);
    const oh = data.states.find((s) => s.key === "OH");
    expect(oh?.views).toBe(1);
    expect(oh?.label).toBe("Ohio");
    expect(data.states.find((s) => s.key === "TX")?.views).toBe(hitCount("state", "TX"));
    expect(data.cities.find((c) => c.key === "austin-tx")?.views).toBe(1);
    expect(data.cities.find((c) => c.key === "dallas-fort-worth-tx")?.label).toBe("Dallas-Fort Worth, TX");
  });

  it("does not change the scene ranking score, weights, or /api/stats payload", async () => {
    const res = await req("/api/stats");
    const stats = (await res.json()) as Record<string, unknown> & { metros: { score: number }[] };
    expect(Object.keys(stats).sort()).toEqual(["emergingMetros", "generatedAt", "metros", "specialEventCount", "states", "summary"]);
    const src = fs.readFileSync(path.join(ROOT, "shared", "stats.ts"), "utf8");
    expect(src).toContain("export const PILLAR_MAX = { rhythm: 25, liveMusic: 20, days: 15, styles: 15, scale: 15, beginner: 10 } as const;");
    expect(src).not.toMatch(/views30|scene_view/);
    const page = fs.readFileSync(path.join(ROOT, "src", "components", "StatsPage.tsx"), "utf8");
    expect(page).toContain("Weekly Rhythm &amp; Volume (25 pts)");
    expect(page).toContain("scene-views-30d");
    expect(typeof computeStats).toBe("function");
  });
});

describe("past-event SEO funnel", () => {
  let upcomingId: string;
  let venueLinkedId: string;

  beforeAll(() => {
    const row = sqlite
      .prepare("SELECT id, data FROM special_events WHERE venue_id IS NOT NULL ORDER BY id LIMIT 1")
      .get() as { id: string; data: string };
    venueLinkedId = row.id;
    upcomingId = (sqlite.prepare("SELECT id FROM special_events ORDER BY id LIMIT 1").get() as { id: string }).id;

    // Create a past copy of a venue-linked event (ended 10 days ago).
    const src = JSON.parse(row.data) as SpecialEvent;
    const pastDate = new Date(Date.now() - 10 * 86_400_000).toISOString().slice(0, 10);
    const past: SpecialEvent = { ...src, id: "past-test-event", date: pastDate, endDate: null };
    sqlite
      .prepare("INSERT INTO special_events (id, data, date, end_date, state, venue_id) VALUES (?, ?, ?, NULL, ?, ?)")
      .run(past.id, JSON.stringify(past), pastDate, past.state, past.venueId);
    const orphan: SpecialEvent = { ...src, id: "past-test-no-venue", date: pastDate, endDate: null, venueId: null };
    sqlite
      .prepare("INSERT INTO special_events (id, data, date, end_date, state, venue_id) VALUES (?, ?, ?, NULL, ?, NULL)")
      .run(orphan.id, JSON.stringify(orphan), pastDate, orphan.state);
  });

  it("serves upcoming event pages with 200 and no past banner", async () => {
    const res = await req(`/events/${upcomingId}`);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain(`<link rel="canonical" href="https://swingdancespot.com/events/${upcomingId}"`);
    expect(html).not.toContain("This event took place on");
  });

  it("keeps expired event URLs alive (200) with the banner linking city, state and venue", async () => {
    const res = await req("/events/past-test-event");
    expect(res.status).toBe(200);
    const html = await res.text();
    const pastDate = new Date(Date.now() - 10 * 86_400_000);
    const long = pastDate.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric", timeZone: "UTC" });
    expect(html).toContain(`This event took place on ${long}.`);
    const ev = JSON.parse(
      (sqlite.prepare("SELECT data FROM special_events WHERE id = 'past-test-event'").get() as { data: string }).data,
    ) as SpecialEvent;
    const banner = html.slice(html.indexOf('data-testid="past-event-banner"'), html.indexOf("</aside>"));
    expect(banner).toMatch(/href="\/cities\/[a-z0-9-]+"/);
    expect(banner).toMatch(/href="\/states\/[a-z-]+"/);
    expect(banner).toContain(`#venue-${encodeURIComponent(ev.venueId!)}`);
    // venue anchor exists on the linked city guide
    const venueRow = sqlite.prepare("SELECT data FROM venues WHERE id = ?").get(ev.venueId!) as { data: string };
    const venue = JSON.parse(venueRow.data) as { city: string; state?: string };
    const m = banner.match(/href="(\/cities\/[a-z0-9-]+)#venue-/);
    expect(m).toBeTruthy();
    const cityHtml = await (await req(m![1])).text();
    expect(cityHtml).toContain(`id="venue-${ev.venueId}"`);
    expect(venue.city).toBeTruthy();

    const noVenue = await (await req("/events/past-test-no-venue")).text();
    expect(noVenue).toContain("This event took place on");
    expect(noVenue).not.toContain("#venue-");
  });

  it("keeps expired events out of upcoming listings and APIs but in the sitemap", async () => {
    const listing = await (await req("/events")).text();
    expect(listing).not.toContain("/events/past-test-event");
    expect(listing).toContain(`/events/${venueLinkedId}`);
    const api = (await (await req("/api/events")).json()) as { events: { id: string }[] };
    expect(api.events.some((e) => e.id === "past-test-event")).toBe(false);
    const sitemap = await (await req("/sitemap.xml")).text();
    expect(sitemap).toContain("<loc>https://swingdancespot.com/events/past-test-event</loc>");
    expect(sitemap).toContain(`<loc>https://swingdancespot.com/events/${upcomingId}</loc>`);
  });

  it("returns 404 for unknown event ids", async () => {
    expect((await req("/events/no-such-event-xyz")).status).toBe(404);
  });
});
