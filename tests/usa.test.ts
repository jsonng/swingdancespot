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
    expect(db.prepare("SELECT COUNT(*) AS n FROM venues WHERE state = 'TX'").get()).toEqual({ n: 44 });
    expect(db.prepare("SELECT COUNT(*) AS n FROM bands WHERE state = 'TX'").get()).toEqual({ n: 11 });
    // Idempotent.
    migrateStates(db);
    expect(db.prepare("SELECT COUNT(*) AS n FROM venues").get()).toEqual({ n: 44 });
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
    expect(regions.body).toMatchObject({ totalVenues: 44, states: [{ code: "TX", name: "Texas", count: 44 }] });

    for (const id of ids) {
      db.prepare("UPDATE venues SET moderation_status = 'approved' WHERE id = ?").run(id);
    }

    const all = await request(app).get("/api/venues").expect(200);
    expect(all.body.venues).toHaveLength(46);
    expect(all.body.venues.every((v: { state: string }) => typeof v.state === "string")).toBe(true);

    const ny = await request(app).get("/api/venues?state=NY").expect(200);
    expect(ny.body.venues.map((v: { state: string }) => v.state)).toEqual(["NY"]);

    const tx = await request(app).get("/api/venues?state=tx").expect(200);
    expect(tx.body.venues).toHaveLength(44);

    const metro = await request(app).get("/api/venues?metro=New%20York%20City").expect(200);
    expect(metro.body.venues).toHaveLength(1);

    const dfw = await request(app).get("/api/venues?state=TX&metro=DFW").expect(200);
    expect(dfw.body.venues.length).toBeGreaterThan(0);
    expect(dfw.body.venues.every((v: { metro: string }) => v.metro === "Dallas-Fort Worth")).toBe(true);

    const style = await request(app).get("/api/venues?style=Lindy%20Hop").expect(200);
    expect(style.body.venues.length).toBeGreaterThan(2);

    const q = await request(app).get("/api/venues?q=los%20angeles").expect(200);
    expect(q.body.venues.map((v: { city: string }) => v.city)).toEqual(["Los Angeles"]);

    // Northeast box includes NYC but not Texas or LA.
    const ne = await request(app).get("/api/venues?bounds=38,-80,45,-70").expect(200);
    expect(ne.body.venues.map((v: { state: string }) => v.state)).toEqual(["NY"]);
    const texas = await request(app).get("/api/venues?bounds=25.8,-106.7,36.6,-93.5").expect(200);
    expect(texas.body.venues).toHaveLength(44);

    await request(app).get("/api/venues?bounds=1,2,3").expect(400);
    await request(app).get("/api/venues?state=ZZ").expect(400);

    regions = await request(app).get("/api/regions").expect(200);
    expect(regions.body.totalVenues).toBe(46);
    expect(regions.body.states.map((s: { code: string; count: number }) => [s.code, s.count])).toEqual([
      ["TX", 44],
      ["CA", 1],
      ["NY", 1],
    ]);
    const txState = regions.body.states[0];
    expect(txState.metros.reduce((a: number, m: { count: number }) => a + m.count, 0)).toBe(44);

    const bandsTx = await request(app).get("/api/bands?state=TX").expect(200);
    expect(bandsTx.body.bands).toHaveLength(11);
    expect(bandsTx.body.bands[0].state).toBe("TX");
    const bandsNy = await request(app).get("/api/bands?state=NY").expect(200);
    expect(bandsNy.body.bands).toHaveLength(0);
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
