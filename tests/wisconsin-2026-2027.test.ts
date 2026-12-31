import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { D1Database, D1PreparedStatement, D1Result } from "@cloudflare/workers-types";
import { beforeAll, describe, expect, it } from "vitest";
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

import { SEED_SPECIAL_EVENTS, SEED_VENUES } from "../server/db";
import { SEED_BANDS } from "../server/bands";
import { occurrenceOn } from "../shared/schedule";

describe("Wisconsin additions", () => {
  const source = JSON.parse(fs.readFileSync(path.join(ROOT, "server/data/us-wave10-wi-in-ia-research.json"), "utf8"));
  const events = JSON.parse(fs.readFileSync(path.join(ROOT, "server/data/special-events-wisconsin-2026-2027.json"), "utf8")).events;
  const venues: [string, string, string][] = [
    ["cream-city-swing-monday-falcon-bowl-milwaukee", "Milwaukee", "milwaukee-wi"],
    ["jumptown-swing-thursday-madison-circus-space-madison", "Madison", "madison-wi"],
    ["jumptown-swing-balboa-cardinal-bar-madison", "Madison", "madison-wi"],
    ["celebrate-swing-horticultural-hall-lake-geneva", "Lake Geneva / Southern Wisconsin", "lake-geneva-wi"],
    ["valley-social-dance-studio-appleton", "Appleton / Fox Valley", "appleton-wi"],
  ];

  it("keeps curated venues, band gig and special events consistent with D1", () => {
    for (const [id, metro] of venues) {
      const v = source.venues.find((x: any) => x.id === id);
      expect(v).toBeDefined();
      expect(SEED_VENUES.filter((x) => x.id === id)).toEqual([v]);
      const row = sqlite.prepare("SELECT data, state FROM venues WHERE id = ?").get(id) as any;
      expect(JSON.parse(row.data)).toEqual(v);
      expect(row.state).toBe("WI");
      expect(v.metro).toBe(metro);
      expect(v.lat).toBeGreaterThan(42.4);
      expect(v.lat).toBeLessThan(47.1);
      expect(v.lng).toBeGreaterThan(-92.9);
      expect(v.lng).toBeLessThan(-86.8);
    }
    const band = SEED_BANDS.find((b) => b.id === "cream-city-hotclub")!;
    const gigRows = sqlite.prepare("SELECT data FROM band_gigs WHERE band_id = ? ORDER BY sort_order").all(band.id) as any[];
    expect(gigRows.map((r) => JSON.parse(r.data))).toEqual(band.gigs);
    expect(band.gigs.filter((g) => g.scheduleText.includes("Dec 31, 2026"))).toHaveLength(1);
    expect(band.gigs.some((g) => g.venueName === "Mitchell Park Domes")).toBe(true);

    for (const e of events) {
      expect(SEED_SPECIAL_EVENTS.filter((x) => x.id === e.id)).toEqual([e]);
      const row = sqlite.prepare("SELECT data FROM special_events WHERE id = ?").get(e.id) as any;
      expect(JSON.parse(row.data)).toEqual(e);
    }
    expect(SEED_SPECIAL_EVENTS.find((e) => e.id === "valentines-2027-uw-superior-valentines-day-swing-dance")?.date).toBe("2027-02-13");
    expect(SEED_SPECIAL_EVENTS.some((e) => /count basie/i.test(e.title) && e.state === "WI")).toBe(false);
  });

  it("publishes each listing on its own city page", async () => {
    for (const [id, , city] of venues) {
      const res = await req("/cities/" + city);
      expect(res.status).toBe(200);
      const html = await res.text();
      const start = html.indexOf('id="venue-' + id + '"');
      expect(start).toBeGreaterThan(-1);
      const card = html.slice(start, html.indexOf("</article>", start));
      expect(card).not.toContain("<strong>Music:</strong> DJ");
    }
    const milwaukee = await (await req("/cities/milwaukee-wi")).text();
    expect(milwaukee).toContain('id="venue-third-coast-swing-falcon-bowl-milwaukee"');
    expect(milwaukee).toContain("Dec 31, 2026");
    expect(milwaukee).not.toContain('id="venue-celebrate-swing-horticultural-hall-lake-geneva"');

    const api = (await (await req("/api/events?state=WI&includePast=1")).json()) as { events: any[] };
    for (const e of events) {
      expect(api.events.find((x) => x.id === e.id)).toEqual(e);
      const res = await req("/events/" + e.id);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain(e.address.split(",")[0]);
    }
  });

  it("follows the published weekdays and third-Sunday schedule", () => {
    const get = (id: string) => SEED_VENUES.find((v) => v.id === id)!.schedule;
    expect(occurrenceOn(get(venues[0][0]), "2027-01-04")).toBe("confirmed");
    expect(occurrenceOn(get(venues[0][0]), "2027-01-05")).toBeNull();
    expect(occurrenceOn(get(venues[1][0]), "2027-01-07")).toBe("confirmed");
    expect(occurrenceOn(get(venues[2][0]), "2027-01-17")).toBe("confirmed");
    expect(occurrenceOn(get(venues[2][0]), "2027-01-10")).toBeNull();
    expect(occurrenceOn(get(venues[3][0]), "2027-01-05")).toBe("confirmed");
  });
});
