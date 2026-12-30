import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { D1Database, D1PreparedStatement, D1Result } from "@cloudflare/workers-types";
import { beforeAll, describe, expect, it } from "vitest";
import { isSpecialEventPast } from "../worker/seo";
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

import { SEED_SPECIAL_EVENTS } from "../server/db";
import { multiDayEventTimeLabel } from "../shared/special-event-time";

describe("Alamo Stomp 2027", () => {
  const id = "workshop-2027-alamo-stomp-san-antonio";
  const curated = JSON.parse(
    fs.readFileSync(path.join(ROOT, "server/data/special-events-san-antonio-alamo-stomp-2027.json"), "utf8"),
  ).events[0];

  it("stores the same event in the curated file, local database and D1 seed", () => {
    expect(SEED_SPECIAL_EVENTS.filter((e) => /alamo stomp/i.test(e.title))).toEqual([curated]);
    const row = sqlite.prepare("SELECT data, date, end_date, state FROM special_events WHERE id = ?").get(id) as any;
    expect(JSON.parse(row.data)).toEqual(curated);
    expect(row.date).toBe("2027-04-02");
    expect(row.end_date).toBe("2027-04-04");
    expect(row.state).toBe("TX");
    expect(curated.coverCharge).toBeNull();
    expect(curated.venueName).toBe("New Living Spiritual Center");
  });

  it("publishes the event through D1 on the API, events list, city page and detail page", async () => {
    const upcoming = !isSpecialEventPast(curated);
    const api = await req("/api/events?state=TX&includePast=1");
    const body = (await api.json()) as { events: any[] };
    expect(body.events.find((e) => e.id === id)).toEqual(curated);

    if (upcoming) {
      for (const route of ["/events", "/cities/san-antonio-tx"]) {
        const res = await req(route);
        expect(res.status).toBe(200);
        const html = await res.text();
        expect(html).toContain('href="/events/' + id + '"');
        expect(html).toContain("Starts 7:30 PM CDT · Ends 8:30 PM CDT on Apr 4");
        expect(html).not.toContain("Dance 7:30 PM–8:30 PM");
      }
      const austin = await (await req("/cities/austin-tx")).text();
      expect(austin).not.toContain('href="/events/' + id + '"');
    }

    const res = await req("/events/" + id);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("702 Donaldson Ave, San Antonio, TX 78201-4851");
    expect(html).toContain('href="https://sasds.org');
    expect(html).not.toContain("Scottish Rite");
    expect(html).not.toContain("<strong>Music:</strong> DJ");
    const blocks = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
    const ld = blocks.find((b) => b["@type"] === "DanceEvent");
    expect(ld).toMatchObject({
      name: "Alamo Stomp 2027",
      startDate: "2027-04-02T19:30:00-05:00",
      endDate: "2027-04-04T20:30:00-05:00",
      location: { name: "New Living Spiritual Center" },
    });
    expect(ld.offers?.price).toBeUndefined();
    expect(multiDayEventTimeLabel(curated)).toBe("Starts 7:30 PM CDT · Ends 8:30 PM CDT on Apr 4");
    expect(multiDayEventTimeLabel({ ...curated, timesSpanEvent: false })).toBeNull();
  });
});
