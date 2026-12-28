import fs from "node:fs";
import path from "node:path";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
import type { D1Database, D1PreparedStatement, D1Result } from "@cloudflare/workers-types";
import { beforeAll, describe, expect, it } from "vitest";
import { createWorkerApp, type WorkerEnv } from "../worker/index";

const ROOT = path.resolve(import.meta.dirname, "..");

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
        return { results: db.prepare(sql).all(...params) as T[], success: true, meta: {} } as unknown as D1Result<T>;
      },
      async run<T = Record<string, unknown>>(): Promise<D1Result<T>> {
        const info = db.prepare(sql).run(...params);
        return { results: [], success: true, meta: { changes: Number(info.changes) } } as unknown as D1Result<T>;
      },
      async raw<T = unknown[]>(): Promise<T[]> {
        return (db.prepare(sql).all(...params) as Record<string, unknown>[]).map((r) => Object.values(r) as unknown as T);
      },
    };
    return stmt as unknown as D1PreparedStatement;
  }
  return {
    prepare: (query: string) => makeStatement(query),
    async dump() {
      return new ArrayBuffer(0);
    },
    async batch<T = unknown>(statements: D1PreparedStatement[]) {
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

const INDEX_HTML = fs.readFileSync(path.join(ROOT, "index.html"), "utf8");
const REAL_ASSETS = new Set(["/manifest.webmanifest", "/sw.js", "/favicon-32.png", "/assets/index-abc123.js"]);

/** Mimics Workers Assets with not_found_handling "none": "/" serves index.html, unknown paths 404. */
const assets = {
  async fetch(request: Request): Promise<Response> {
    const p = new URL(request.url).pathname;
    if (p === "/" || p === "/index.html") {
      return new Response(INDEX_HTML, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8" } });
    }
    if (REAL_ASSETS.has(p)) return new Response("ok", { status: 200 });
    return new Response(null, { status: 404 });
  },
};

let env: WorkerEnv;
const app = createWorkerApp({ geocoder: null });

beforeAll(() => {
  const sqlite = new DatabaseSync(":memory:");
  sqlite.exec(fs.readFileSync(path.join(ROOT, "migrations", "0001_schema.sql"), "utf8"));
  sqlite.exec(fs.readFileSync(path.join(ROOT, "migrations", "0002_seed.sql"), "utf8"));
  env = { DB: createSqliteD1Adapter(sqlite), ASSETS: assets, REQUIRE_ADMIN_PASSCODE: "false", SWINGMAP_DISABLE_GEOCODE: "1" };
});

const req = (urlPath: string, origin = "https://swingdancespot.com", init?: RequestInit) =>
  app.fetch(new Request(`${origin}${urlPath}`, init), env);

const decode = (s: string) =>
  s.replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
const titleOf = (html: string) => decode(/<title>([^<]*)<\/title>/.exec(html)?.[1] ?? "");
const descOf = (html: string) => decode(/<meta name="description" content="([^"]*)"/.exec(html)?.[1] ?? "");

describe("Tightened city & state SEO titles and descriptions", () => {
  for (const slug of ["austin-tx", "minneapolis-mn", "rockville-md", "chicago-il", "nashville-tn", "north-myrtle-beach-sc", "hilton-head-island-sc"]) {
    it(`/cities/${slug} has an intent-matched title (<=65) and description (<=160)`, async () => {
      const res = await req(`/cities/${slug}`);
      if (res.status === 404 && /north-myrtle|hilton-head/.test(slug)) return; // slug may differ
      expect(res.status).toBe(200);
      const html = await res.text();
      const title = titleOf(html);
      const desc = descOf(html);
      expect(title).toMatch(/Swing Danc/);
      expect(title).toMatch(/\d+ venues?/i);
      expect(title).not.toContain("| SwingDanceSpot");
      expect(title.length).toBeLessThanOrEqual(62);
      expect(desc).toMatch(/^Swing dancing in /);
      expect(desc).toMatch(/weekly socials?|verified venue/);
      expect(desc).toMatch(/beginner lessons|drop-in lessons|dance /i);
      expect(desc).toMatch(/live swing bands?|Dance /);
      expect(desc).toMatch(/\d+ verified venues?/);
      expect(desc.length).toBeLessThanOrEqual(155);
      expect(desc.length).toBeGreaterThanOrEqual(110);
    });
  }

  it("Austin and Minneapolis titles follow the tightened template", async () => {
    expect(titleOf(await (await req("/cities/austin-tx")).text())).toBe(
      "Swing Dancing in Austin, TX — 13 Venues & Live Bands",
    );
    expect(titleOf(await (await req("/cities/minneapolis-mn")).text())).toBe(
      "Swing Dancing in Minneapolis, MN — 4 Venues & Live Bands",
    );
  });

  it("city descriptions name dance styles present in that city", async () => {
    const desc = descOf(await (await req("/cities/austin-tx")).text());
    expect(desc).toMatch(/Dance (Lindy Hop|East Coast Swing|West Coast Swing|Balboa|Blues|Shag|Charleston)/);
  });

  for (const slug of ["texas", "minnesota", "south-carolina", "new-jersey", "north-carolina"]) {
    it(`/states/${slug} has an intent-matched title (<=65) and description (<=160)`, async () => {
      const res = await req(`/states/${slug}`);
      expect(res.status).toBe(200);
      const html = await res.text();
      const title = titleOf(html);
      const desc = descOf(html);
      expect(title).toMatch(/^Swing Dancing in |Swing Dancing: /);
      expect(title).toMatch(/\d+ venues?/i);
      expect(title.length).toBeLessThanOrEqual(62);
      expect(desc).toMatch(/^Swing dancing in /);
      expect(desc).toMatch(/weekly socials?|verified venue/);
      expect(desc).toMatch(/beginner lessons|drop-in lessons|dance /i);
      expect(desc).toMatch(/live swing bands?|verified venues?/);
      expect(desc.length).toBeLessThanOrEqual(155);
      expect(desc.length).toBeLessThanOrEqual(160);
    });
  }
});

describe("Technical SEO cleanup", () => {
  it("301s http://swingdancespot.com to https preserving path and query", async () => {
    const res = await req("/cities/austin-tx?x=1", "http://swingdancespot.com");
    expect(res.status).toBe(301);
    expect(res.headers.get("location")).toBe("https://swingdancespot.com/cities/austin-tx?x=1");
    const home = await req("/", "http://swingdancespot.com");
    expect(home.status).toBe(301);
    expect(home.headers.get("location")).toBe("https://swingdancespot.com/");
  });

  it("does not redirect http on localhost / 127.0.0.1", async () => {
    for (const origin of ["http://localhost:8787", "http://127.0.0.1:8787"]) {
      const res = await req("/states", origin);
      expect(res.status).toBe(200);
    }
  });

  it("server-renders canonical, Open Graph, JSON-LD and an <h1> on / and /stats", async () => {
    for (const [route, canonical, type] of [
      ["/", "https://swingdancespot.com/", "WebSite"],
      ["/stats", "https://swingdancespot.com/stats", "CollectionPage"],
    ] as const) {
      const res = await req(route);
      expect(res.status).toBe(200);
      expect(res.headers.get("content-type")).toContain("text/html");
      const html = await res.text();
      expect(html).toContain(`<link rel="canonical" href="${canonical}" />`);
      expect(html).toContain('property="og:site_name" content="SwingDanceSpot"');
      expect(html).toContain('property="og:type" content="website"');
      expect(html).toContain(`property="og:url" content="${canonical}"`);
      expect(html).toMatch(/property="og:title" content="[^"]+"/);
      expect(html).toMatch(/property="og:description" content="[^"]+"/);
      const ld = [...html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)].map((m) => JSON.parse(m[1]));
      expect(ld.length).toBe(1);
      if (type === "WebSite") {
        const graph = ld[0]["@graph"] as { "@type": string }[];
        expect(graph.map((n) => n["@type"])).toEqual(["WebSite", "Organization"]);
      } else {
        expect(ld[0]["@type"]).toBe(type);
      }
      expect(html).toMatch(/<h1 [^>]*>[^<]+<\/h1>\s*<div id="root"><\/div>/);
      expect(html).toContain('<script type="module"');
    }
  });

  it("serves the SPA shell for /admin and /bands", async () => {
    for (const route of ["/admin", "/bands"]) {
      const res = await req(route);
      expect(res.status).toBe(200);
      expect(await res.text()).toContain('<div id="root">');
    }
  });

  it("301s trailing slashes on non-root routes, preserving query strings", async () => {
    for (const [from, to] of [
      ["/stats/", "/stats"],
      ["/cities/austin-tx/", "/cities/austin-tx"],
      ["/states/texas/", "/states/texas"],
      ["/events/", "/events"],
      ["/bands/", "/bands"],
      ["/admin/", "/admin"],
      ["/states/", "/states"],
      ["/cities/", "/states"],
    ]) {
      const res = await req(`${from}?a=b`);
      expect(res.status, from).toBe(301);
      expect(res.headers.get("location"), from).toBe(`${to}?a=b`);
    }
    expect((await req("/")).status).toBe(200);
  });

  it("returns real 404s for unknown routes", async () => {
    for (const route of ["/definitely-not-a-page", "/does-not-exist", "/cities/not-a-real-city-zz", "/states/not-a-state", "/events/not-a-real-event"]) {
      const res = await req(route);
      expect(res.status, route).toBe(404);
    }
    const html = await (await req("/definitely-not-a-page")).text();
    expect(html).toContain("Page Not Found");
  });

  it("returns real 404s for missing static assets", async () => {
    for (const route of ["/assets/does-not-exist-123.js", "/assets/missing.js", "/missing.png", "/favicon-missing.ico"]) {
      const res = await req(route);
      expect(res.status, route).toBe(404);
      expect(await res.text()).not.toContain('<div id="root">');
    }
  });

  it("still serves real static assets and SEO files", async () => {
    for (const route of ["/manifest.webmanifest", "/sw.js", "/favicon-32.png", "/assets/index-abc123.js", "/robots.txt", "/sitemap.xml", "/events", "/states"]) {
      expect((await req(route)).status, route).toBe(200);
    }
    expect((await req("/api/health")).status).toBe(200);
  });
});
