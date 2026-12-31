import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../server/app";
import { migrateStates, openDatabase } from "../server/db";
import { createStore } from "../server/store";
import { isInUSA, normalizeState } from "../shared/states";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "swingmap-usa-"));
const CLIENT = "usa-client-0001";
let n = 0;

function makeApp() {
  const file = path.join(tmp, "u" + n++ + ".db");
  const db = openDatabase(file);
  return { file, db, app: createApp({ store: createStore(db) }) };
}

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

const base = {
  name: "Nationwide Test Swing",
  organizer: "Test Swing Club",
  address: "100 Main Street",
  venueType: "hall",
  sizeTier: "medium",
  frequency: "weekly",
  daysOfWeek: [5],
  socialStart: "20:00",
  styles: ["Lindy Hop"],
  musicType: "dj",
  beginnerLesson: true,
};

describe("nationwide state support", () => {
  it("backfills existing venues and bands to TX and adds the state column", () => {
    const { db } = makeApp();
    const vcols = (db.prepare("PRAGMA table_info(venues)").all() as { name: string }[]).map((c) => c.name);
    const bcols = (db.prepare("PRAGMA table_info(bands)").all() as { name: string }[]).map((c) => c.name);
    expect(vcols).toContain("state");
    expect(bcols).toContain("state");
    expect(db.prepare("SELECT COUNT(*) AS n FROM venues WHERE state = 'TX'").get()).toEqual({ n: 72 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM bands WHERE state = 'TX'").get()).toEqual({ n: 16 });
    // Idempotent.
    migrateStates(db);
    expect(db.prepare("SELECT COUNT(*) AS n FROM venues").get()).toEqual({ n: 728 });
    db.close();
  });

  it("accepts submissions from any US state and defaults to TX", async () => {
    const { db, app } = makeApp();
    const ny = await request(app)
      .post("/api/venues")
      .set("x-client-id", CLIENT)
      .send({ ...base, city: "New York", state: "ny", metro: "New York City", lat: 40.7306, lng: -73.9866 })
      .expect(201);
    expect(ny.body.venue).toMatchObject({ state: "NY", city: "New York", metro: "New York City", moderationStatus: "pending" });

    const ca = await request(app)
      .post("/api/venues")
      .set("x-client-id", CLIENT)
      .send({ ...base, name: "LA Swing Night", city: "Los Angeles", state: "California", lat: 34.0522, lng: -118.2437 })
      .expect(201);
    expect(ca.body.venue).toMatchObject({ state: "CA", metro: "Los Angeles" });

    const tx = await request(app).post("/api/venues").set("x-client-id", CLIENT).send({ ...base, city: "Waco" }).expect(201);
    expect(tx.body.venue).toMatchObject({ state: "TX" });

    await request(app)
      .post("/api/venues")
      .set("x-client-id", CLIENT)
      .send({ ...base, city: "Toronto", state: "ON", lat: 43.65, lng: -79.38 })
      .expect(400);
    // Outside the USA is rejected even with a valid state.
    await request(app)
      .post("/api/venues")
      .set("x-client-id", CLIENT)
      .send({ ...base, city: "London", state: "NY", lat: 51.5, lng: -0.12 })
      .expect(400);
    db.close();
  });

  it("filters venues by state, metro, style, q and bounds, and lists regions", async () => {
    const { db, app } = makeApp();
    const ids: string[] = [];
    for (const s of [
      { city: "New York", state: "NY", metro: "New York City", lat: 40.7306, lng: -73.9866 },
      { city: "Los Angeles", state: "CA", metro: "Los Angeles", lat: 34.0522, lng: -118.2437 },
    ]) {
      const res = await request(app)
        .post("/api/venues")
        .set("x-client-id", CLIENT)
        .send({ ...base, name: s.city + " Swing Test", ...s })
        .expect(201);
      ids.push(res.body.venue.id);
    }
    // Pending submissions stay hidden until approved.
    let regions = await request(app).get("/api/regions").expect(200);
    expect(regions.body.totalVenues).toBe(728);
    expect(regions.body.states.find((s: { code: string }) => s.code === "TX")).toMatchObject({ code: "TX", name: "Texas", count: 72 });
    expect(regions.body.states.map((s: { code: string }) => s.code).sort()).toEqual(["AL", "AR", "AZ", "CA", "CO", "CT", "DC", "FL", "GA", "IA", "ID", "IL", "IN", "KS", "KY", "LA", "MA", "MD", "ME", "MI", "MN", "MO", "NC", "NE", "NJ", "NM", "NV", "NY", "OH", "OK", "OR", "PA", "RI", "SC", "TN", "TX", "UT", "VA", "WA", "WI", "WV"]);

    for (const id of ids) {
      db.prepare("UPDATE venues SET moderation_status = 'approved' WHERE id = ?").run(id);
    }

    const all = await request(app).get("/api/venues").expect(200);
    expect(all.body.venues).toHaveLength(730);
    expect(all.body.venues.every((v: { state: string }) => typeof v.state === "string")).toBe(true);

    const ny = await request(app).get("/api/venues?state=NY").expect(200);
    expect(ny.body.venues).toHaveLength(33); // 32 seeded NY venues + the approved test submission
    expect(ny.body.venues.every((v: { state: string }) => v.state === "NY")).toBe(true);

    const tx = await request(app).get("/api/venues?state=tx").expect(200);
    expect(tx.body.venues).toHaveLength(72);

    const metro = await request(app).get("/api/venues?metro=New%20York%20City").expect(200);
    expect(metro.body.venues).toHaveLength(18); // 17 seeded NYC venues + the approved test submission
    expect(metro.body.venues.map((v: { id: string }) => v.id)).toContain(ids[0]);

    const dfw = await request(app).get("/api/venues?state=TX&metro=DFW").expect(200);
    expect(dfw.body.venues.length).toBeGreaterThan(0);
    expect(dfw.body.venues.every((v: { metro: string }) => v.metro === "Dallas-Fort Worth")).toBe(true);

    const style = await request(app).get("/api/venues?style=Lindy%20Hop").expect(200);
    expect(style.body.venues.length).toBeGreaterThan(2);

    const q = await request(app).get("/api/venues?q=los%20angeles").expect(200);
    expect(q.body.venues.length).toBeGreaterThan(1);
    // Matches on city or description text; every hit is in California.
    expect(q.body.venues.some((v: { city: string }) => v.city === "Los Angeles")).toBe(true);
    expect(q.body.venues.every((v: { state: string }) => v.state === "CA")).toBe(true);
    expect(q.body.venues.map((v: { id: string }) => v.id)).toContain(ids[1]);

    // Northeast box includes NYC but not Texas or LA.
    const ne = await request(app).get("/api/venues?bounds=38,-80,45,-70").expect(200);
    expect(ne.body.venues.length).toBeGreaterThan(1);
    // Northeast box includes NYC plus Wave 4 Boston (MA), DC metro (DC/MD/VA) Wave 7 Pennsylvania and NJ statewide, but not Texas or LA.
    expect(ne.body.venues.every((v: { state: string }) => ["NY", "MA", "DC", "MD", "VA", "PA", "NJ", "CT", "ME", "RI", "WV"].includes(v.state))).toBe(true);
    expect(ne.body.venues.some((v: { state: string }) => v.state === "NY")).toBe(true);
    expect(ne.body.venues.some((v: { state: string }) => v.state === "MA")).toBe(true);
    const texas = await request(app).get("/api/venues?bounds=25.8,-106.7,36.6,-93.5").expect(200);
    expect(texas.body.venues).toHaveLength(92); // 72 Texas + 11 New Mexico venues inside the box (Wave 6) + 7 Oklahoma + 2 Arkansas (Fayetteville)

    await request(app).get("/api/venues?bounds=1,2,3").expect(400);
    await request(app).get("/api/venues?state=ZZ").expect(400);

    regions = await request(app).get("/api/regions").expect(200);
    expect(regions.body.totalVenues).toBe(730);
    expect(regions.body.states.map((s: { code: string; count: number }) => [s.code, s.count])).toEqual([
      ["CA", 103],
      ["TX", 72],
      ["NY", 33],
      ["CO", 28],
      ["IL", 27],
      ["SC", 24],
      ["MA", 23],
      ["VA", 21],
      ["FL", 20],
      ["WA", 20],
      ["PA", 19],
      ["UT", 19],
      ["OR", 18],
      ["TN", 18],
      ["AZ", 17],
      ["ID", 17],
      ["NC", 17],
      ["MI", 16],
      ["MN", 16],
      ["OH", 15],
      ["MD", 14],
      ["MO", 14],
      ["GA", 13],
      ["WI", 13],
      ["NV", 12],
      ["NM", 12],
      ["AL", 11],
      ["CT", 10],
      ["KY", 10],
      ["LA", 10],
      ["NJ", 10],
      ["KS", 8],
      ["AR", 7],
      ["IN", 7],
      ["OK", 7],
      ["NE", 6],
      ["RI", 6],
      ["WV", 6],
      ["IA", 5],
      ["ME", 4],
      ["DC", 2],
    ]);
    const txState = regions.body.states.find((s: { code: string }) => s.code === "TX");
    expect(txState.metros.reduce((a: number, m: { count: number }) => a + m.count, 0)).toBe(72);

    const bandsTx = await request(app).get("/api/bands?state=TX").expect(200);
    expect(bandsTx.body.bands).toHaveLength(16);
    expect(bandsTx.body.bands[0].state).toBe("TX");
    const bandsNy = await request(app).get("/api/bands?state=NY").expect(200);
    expect(bandsNy.body.bands).toHaveLength(12);
    expect(bandsNy.body.bands.every((b: { state: string }) => b.state === "NY")).toBe(true);
    const bandsMetro = await request(app).get("/api/bands?metro=Austin").expect(200);
    expect(bandsMetro.body.bands.length).toBeGreaterThan(0);
    db.close();
  });

  it("sets public cache headers on read endpoints but never on admin", async () => {
    const { db, app } = makeApp();
    const want = "public, max-age=60, stale-while-revalidate=300";
    for (const p of ["/api/venues", "/api/bands", "/api/regions"]) {
      const res = await request(app).get(p).expect(200);
      expect(res.headers["cache-control"]).toBe(want);
    }
    // Per-visitor venue lists (with the caller's own votes) are not shared-cacheable.
    const mine = await request(app).get("/api/venues").set("x-client-id", CLIENT).expect(200);
    expect(mine.headers["cache-control"]).toBe("no-store");
    for (const p of ["/api/admin/status", "/api/admin/submissions", "/api/admin/reports", "/api/admin/contact"]) {
      const res = await request(app).get(p).expect(200);
      expect(res.headers["cache-control"]).toBe("no-store");
    }
    db.close();
  });

  it("recognizes US states and USA coordinates", () => {
    expect(normalizeState("California")).toBe("CA");
    expect(normalizeState("dc")).toBe("DC");
    expect(normalizeState("ZZ")).toBeNull();
    expect(isInUSA(40.73, -73.99)).toBe(true);
    expect(isInUSA(61.2, -149.9)).toBe(true);
    expect(isInUSA(21.3, -157.8)).toBe(true);
    expect(isInUSA(51.5, -0.12)).toBe(false);
  });
});

describe("nationwide US seed (Wave 1 + Wave 2 + regional expansions)", () => {
  it("seeds 728 approved venues and 250 bands across 41 states/DC, idempotently", async () => {
    const { file, db } = makeApp();
    db.close();
    const reopened = openDatabase(file); // second startup must not duplicate anything
    const count = (sql: string) => (reopened.prepare(sql).get() as { n: number }).n;
    expect(count("SELECT COUNT(*) AS n FROM venues")).toBe(728);
    expect(count("SELECT COUNT(*) AS n FROM venues WHERE moderation_status = 'approved' AND origin = 'seed'")).toBe(728);
    expect(count("SELECT COUNT(*) AS n FROM bands")).toBe(250);
    expect(count("SELECT COUNT(DISTINCT id) AS n FROM venues")).toBe(728);
    expect(
      reopened.prepare("SELECT state, COUNT(*) AS n FROM venues GROUP BY state ORDER BY state").all(),
    ).toEqual([
      { state: "AL", n: 11 },
      { state: "AR", n: 7 },
      { state: "AZ", n: 17 },
      { state: "CA", n: 102 },
      { state: "CO", n: 28 },
      { state: "CT", n: 10 },
      { state: "DC", n: 2 },
      { state: "FL", n: 20 },
      { state: "GA", n: 13 },
      { state: "IA", n: 5 },
      { state: "ID", n: 17 },
      { state: "IL", n: 27 },
      { state: "IN", n: 7 },
      { state: "KS", n: 8 },
      { state: "KY", n: 10 },
      { state: "LA", n: 10 },
      { state: "MA", n: 23 },
      { state: "MD", n: 14 },
      { state: "ME", n: 4 },
      { state: "MI", n: 16 },
      { state: "MN", n: 16 },
      { state: "MO", n: 14 },
      { state: "NC", n: 17 },
      { state: "NE", n: 6 },
      { state: "NJ", n: 10 },
      { state: "NM", n: 12 },
      { state: "NV", n: 12 },
      { state: "NY", n: 32 },
      { state: "OH", n: 15 },
      { state: "OK", n: 7 },
      { state: "OR", n: 18 },
      { state: "PA", n: 19 },
      { state: "RI", n: 6 },
      { state: "SC", n: 24 },
      { state: "TN", n: 18 },
      { state: "TX", n: 72 },
      { state: "UT", n: 19 },
      { state: "VA", n: 21 },
      { state: "WA", n: 20 },
      { state: "WI", n: 13 },
      { state: "WV", n: 6 },
    ]);
    expect(
      reopened.prepare("SELECT state, COUNT(*) AS n FROM bands GROUP BY state ORDER BY state").all(),
    ).toEqual([
      { state: "AL", n: 4 },
      { state: "AR", n: 6 },
      { state: "AZ", n: 5 },
      { state: "CA", n: 30 },
      { state: "CO", n: 9 },
      { state: "CT", n: 4 },
      { state: "DC", n: 4 },
      { state: "FL", n: 7 },
      { state: "GA", n: 7 },
      { state: "IA", n: 2 },
      { state: "ID", n: 1 },
      { state: "IL", n: 13 },
      { state: "IN", n: 3 },
      { state: "KY", n: 4 },
      { state: "LA", n: 6 },
      { state: "MA", n: 9 },
      { state: "MD", n: 3 },
      { state: "ME", n: 3 },
      { state: "MI", n: 5 },
      { state: "MN", n: 6 },
      { state: "MO", n: 6 },
      { state: "NC", n: 5 },
      { state: "NE", n: 3 },
      { state: "NJ", n: 6 },
      { state: "NM", n: 4 },
      { state: "NV", n: 4 },
      { state: "NY", n: 12 },
      { state: "OH", n: 5 },
      { state: "OK", n: 5 },
      { state: "OR", n: 8 },
      { state: "PA", n: 7 },
      { state: "RI", n: 3 },
      { state: "SC", n: 2 },
      { state: "TN", n: 10 },
      { state: "TX", n: 16 },
      { state: "UT", n: 3 },
      { state: "VA", n: 5 },
      { state: "WA", n: 9 },
      { state: "WI", n: 5 },
      { state: "WV", n: 1 },
    ]);
    // Every linked band gig points at a seeded venue.
    expect(
      count(
        "SELECT COUNT(*) AS n FROM band_gigs g WHERE g.venue_id IS NOT NULL AND g.venue_id NOT IN (SELECT id FROM venues)",
      ),
    ).toBe(0);
    reopened.close();
  });

  it("lists all 41 states/DC in /api/regions and filters venues by each new state", async () => {
    const { db, app } = makeApp();
    const regions = await request(app).get("/api/regions").expect(200);
    expect(regions.body.totalVenues).toBe(728);
    const counts = Object.fromEntries(
      regions.body.states.map((s: { code: string; count: number }) => [s.code, s.count]),
    );
    expect(counts).toEqual({ TX: 72, CA: 102, NY: 32, IL: 27, WA: 20, LA: 10, CO: 28, MA: 23, DC: 2, MD: 14, VA: 21, GA: 13, OR: 18, FL: 20, NC: 17, MN: 16, TN: 18, AZ: 17, UT: 19, NV: 12, NM: 12, PA: 19, MI: 16, OH: 15, MO: 14, OK: 7, KY: 10, NJ: 10, SC: 24, WI: 13, IN: 7, IA: 5, ID: 17, CT: 10, AL: 11, NE: 6, KS: 8, AR: 7, ME: 4, RI: 6, WV: 6 });
    for (const [state, n] of [["NY", 32], ["CA", 102], ["CO", 28], ["IL", 27], ["LA", 10], ["WA", 20], ["TX", 72], ["MA", 23], ["DC", 2], ["MD", 14], ["VA", 21], ["GA", 13], ["OR", 18], ["FL", 20], ["NC", 17], ["MN", 16], ["TN", 18], ["AZ", 17], ["UT", 19], ["NV", 12], ["NM", 12], ["PA", 19], ["MI", 16], ["OH", 15], ["MO", 14], ["OK", 7], ["KY", 10], ["NJ", 10], ["SC", 24], ["WI", 13], ["IN", 7], ["IA", 5], ["ID", 17], ["CT", 10], ["AL", 11], ["NE", 6], ["KS", 8], ["AR", 7], ["ME", 4], ["RI", 6], ["WV", 6]] as const) {
      const res = await request(app).get("/api/venues").query({ state }).expect(200);
      expect(res.body.venues).toHaveLength(n);
      for (const v of res.body.venues as { state: string; lat: number; lng: number }[]) {
        expect(v.state).toBe(state);
        expect(isInUSA(v.lat, v.lng)).toBe(true);
      }
    }
    const health = await request(app).get("/api/health").expect(200);
    expect(health.body.venues).toBe(728);
    db.close();
  });

  it("finds newly imported bands by name and links them to their venues", async () => {
    const { db, app } = makeApp();
    const tuba = await request(app).get("/api/bands").query({ q: "Tuba Skinny" }).expect(200);
    expect((tuba.body.bands as { name: string; state: string }[]).map((b) => [b.name, b.state])).toEqual([
      ["Tuba Skinny", "LA"],
      ["Jonathan Doyle (Swingtet / Quartet)", "WA"], // bio mentions his Tuba Skinny roots (Wave 8)
    ]);
    const stout = await request(app).get("/api/bands").query({ q: "Jonathan Stout" }).expect(200);
    expect((stout.body.bands as { state: string }[]).map((b) => b.state)).toEqual(["CA"]);
    const bands = (await request(app).get("/api/bands").expect(200)).body.bands as { id: string }[];
    expect(bands).toHaveLength(250);
    const venues = (await request(app).get("/api/venues").expect(200)).body.venues as {
      id: string;
      bands?: { id: string }[];
    }[];
    const spotted = venues.find((v) => v.id === "spotted-cat-music-club-nola");
    expect(spotted?.bands?.map((b) => b.id).sort()).toEqual([
      "shake-em-up-jazz-band",
      "shotgun-jazz-band",
      "smoking-time-jazz-club",
    ]);
    db.close();
  });
});
