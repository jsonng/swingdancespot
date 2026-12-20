import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "../server/app";
import { openDatabase } from "../server/db";
import { classifyOutcome, createAdminScraper, normalizeRun } from "../server/scraperAdmin";
import { createStore } from "../server/store";

const PASS = "test-passcode-123";

let tmp: string;
let lastRunFile: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), "swingspan-scrape-"));
  lastRunFile = path.join(tmp, "last-run.json");
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

function fakeResult(id: string, name: string, overrides: Record<string, unknown> = {}) {
  return {
    venueId: id,
    venueName: name,
    urls: ["https://example.com/" + id],
    fetches: [],
    parseQuality: "complete",
    strategies: ["json-ld"],
    source: "html",
    events: [{ title: "Swing Night", date: "2026-12-24" }],
    recurringSchedule: [],
    coverCharge: null,
    error: null,
    ai: { attempted: false, status: "not_needed" },
    ...overrides,
  };
}

function setup(scrapeVenues?: Parameters<typeof createAdminScraper>[0] extends infer D ? (D extends { scrapeVenues?: infer F } ? F : never) : never) {
  const db = openDatabase(":memory:");
  const store = createStore(db);
  const calls: { venues: unknown[]; options: unknown }[] = [];
  const adminScraper = createAdminScraper({
    lastRunFile,
    scrapeVenues:
      scrapeVenues ??
      (async (venues, options) => {
        calls.push({ venues, options });
        return {
          results: venues.map((v, i) =>
            i === 1
              ? fakeResult(v.id, v.name, {
                  parseQuality: "fetch_error",
                  source: "none",
                  events: [],
                  error: v.website + ": bot_challenge (incapsula)",
                  ai: { attempted: false, status: "skipped_fetch_error" },
                })
              : fakeResult(v.id, v.name),
          ) as never,
          metrics: {},
          aiBudget: { maxAiCalls: options.maxAiCalls ?? 5, used: 0 },
        };
      }),
  });
  const app = createApp({ store, adminPasscode: PASS, requireAdminPasscode: true, geocoder: null, adminScraper });
  return { app, store, calls };
}

describe("admin scraper API", () => {
  it("requires the admin passcode", async () => {
    const { app } = setup();
    await request(app).get("/api/admin/scrape/last").expect(401);
    await request(app).post("/api/admin/scrape").send({ limit: 2 }).expect(401);
    await request(app).post("/api/admin/scrape").set("X-Admin-Passcode", "wrong").send({}).expect(401);
  });

  it("returns the last run (null before any run) with the passcode", async () => {
    const { app } = setup();
    const res = await request(app).get("/api/admin/scrape/last").set("X-Admin-Passcode", PASS).expect(200);
    expect(res.body).toEqual({ run: null, running: false });
  });

  it("runs the hybrid scraper on approved venues, classifies results and saves the run", async () => {
    const { app, calls } = setup();
    const res = await request(app)
      .post("/api/admin/scrape")
      .set("Authorization", `Bearer ${PASS}`)
      .send({ limit: 3 })
      .expect(200);
    expect(calls).toHaveLength(1);
    expect(calls[0].venues).toHaveLength(3);
    expect(calls[0].options).toMatchObject({ allowAiFallback: true, maxAiCalls: 5 });
    expect(res.body.summary).toMatchObject({ total: 3, htmlParsed: 2, botCheck: 1, botCheckOrFetchError: 1 });
    expect(res.body.results.map((r: { outcome: string }) => r.outcome)).toEqual(["html_parsed", "bot_check", "html_parsed"]);
    expect(res.body.results[0]).toMatchObject({ method: "HTML", eventCount: 1 });
    expect(typeof res.body.ranAt).toBe("string");

    const saved = JSON.parse(fs.readFileSync(lastRunFile, "utf8"));
    expect(saved.ranAt).toBe(res.body.ranAt);
    const last = await request(app).get("/api/admin/scrape/last").set("X-Admin-Passcode", PASS).expect(200);
    expect(last.body.run.summary.total).toBe(3);
  });

  it("defaults to a quick batch of 8 and treats limit 'all' as every venue with a URL", async () => {
    const { app, calls, store } = setup();
    await request(app).post("/api/admin/scrape").set("X-Admin-Passcode", PASS).send({}).expect(200);
    expect(calls[0].venues).toHaveLength(8);
    const all = await request(app).post("/api/admin/scrape").set("X-Admin-Passcode", PASS).send({ limit: "all" }).expect(200);
    const withUrls = store.listVenues(null).filter((v) => v.calendarUrl || v.website).length;
    expect(calls[1].venues).toHaveLength(withUrls);
    expect(all.body.run.options.limit).toBe("all");
  });

  it("rejects invalid options", async () => {
    const { app } = setup();
    await request(app).post("/api/admin/scrape").set("X-Admin-Passcode", PASS).send({ limit: -1 }).expect(400);
    await request(app).post("/api/admin/scrape").set("X-Admin-Passcode", PASS).send({ bogus: true }).expect(400);
  });

  it("returns 409 while a run is already in progress", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const { app } = setup(async () => {
      await gate;
      return { results: [], metrics: {}, aiBudget: { maxAiCalls: 5, used: 0 } };
    });
    const first = request(app).post("/api/admin/scrape").set("X-Admin-Passcode", PASS).send({ limit: 1 }).then((r) => r);
    await new Promise((r) => setTimeout(r, 50));
    await request(app).post("/api/admin/scrape").set("X-Admin-Passcode", PASS).send({ limit: 1 }).expect(409);
    release();
    expect((await first).status).toBe(200);
  });
});

describe("scraper outcome classification", () => {
  it("maps raw hybrid results to UI outcomes", () => {
    expect(classifyOutcome(fakeResult("a", "A") as never)).toBe("html_parsed");
    expect(classifyOutcome(fakeResult("a", "A", { source: "ai", parseQuality: "empty" }) as never)).toBe("ai_parsed");
    expect(
      classifyOutcome(fakeResult("a", "A", { parseQuality: "fetch_error", error: "https://x: bot_challenge (cloudflare)" }) as never),
    ).toBe("bot_check");
    expect(classifyOutcome(fakeResult("a", "A", { parseQuality: "fetch_error", error: "https://x: HTTP 404" }) as never)).toBe(
      "fetch_error",
    );
    expect(
      classifyOutcome(fakeResult("a", "A", { parseQuality: "empty", ai: { attempted: false, status: "skipped_no_api_key" } }) as never),
    ).toBe("ai_skipped_no_key");
    expect(classifyOutcome(fakeResult("a", "A", { parseQuality: "partial", ai: { attempted: false, status: "skipped_ai_disabled" } }) as never)).toBe(
      "incomplete",
    );
  });

  it("normalizes the older CLI last-run format", () => {
    const run = normalizeRun({
      ranAt: "2026-12-20T19:18:08.110Z",
      results: [fakeResult("a", "A"), fakeResult("b", "B", { parseQuality: "fetch_error", error: "bot_challenge (incapsula)" })],
    });
    expect(run?.summary).toMatchObject({ total: 2, htmlParsed: 1, botCheck: 1 });
    expect(run?.results[1].outcome).toBe("bot_check");
  });
});
