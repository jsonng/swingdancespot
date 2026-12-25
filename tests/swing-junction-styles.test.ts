import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../server/app";
import { openDatabase, SEED_VENUES } from "../server/db";
import { createStore } from "../server/store";

/**
 * Regression: venues that run different styles on different nights were stored as one entry with
 * one combined style list. Cards, detail pages and the style filter use that venue-level list, so
 * e.g. Swing Junction's Monday West Coast Swing night displayed "Lindy Hop" and "East Coast Swing".
 * Each such night (or group of same-style nights) is now its own entry with only that night's styles.
 */
const MONDAY = "swing-junction-new-braunfels";
const TUESDAY = "swing-junction-tuesday-swing-lindy-new-braunfels";
const REMOVED_THURSDAY_SALSA = "swing-junction-thursday-salsa-new-braunfels";

type V = { id: string; name: string; organizer: string; styles: string[]; schedule: { daysOfWeek: number[]; scheduleSummary: string } };

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "swingmap-swing-junction-"));
let db: ReturnType<typeof openDatabase>;
let app: ReturnType<typeof createApp>;

beforeAll(() => {
  db = openDatabase(path.join(tmp, "test.db"));
  app = createApp({ store: createStore(db) });
});

afterAll(() => {
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

async function stateVenues(state: string): Promise<V[]> {
  const res = await request(app).get("/api/venues?state=" + state);
  expect(res.status).toBe(200);
  return res.body.venues as V[];
}

async function byId(state: string, id: string): Promise<V> {
  const v = (await stateVenues(state)).find((x) => x.id === id);
  expect(v, id + " should be listed").toBeDefined();
  return v!;
}

describe("Swing Junction Monday/Tuesday styles", () => {
  it("lists Monday as West Coast Swing only", async () => {
    const monday = await byId("TX", MONDAY);
    expect(monday.schedule.daysOfWeek).toEqual([1]);
    expect(monday.styles).toEqual(["West Coast Swing"]);
  });

  it("lists Tuesday as Lindy Hop & East Coast Swing, without West Coast Swing", async () => {
    const tuesday = await byId("TX", TUESDAY);
    expect(tuesday.schedule.daysOfWeek).toEqual([2]);
    expect(tuesday.styles).toEqual(["Lindy Hop", "East Coast Swing"]);
  });

  it("has exactly the two swing nights and no Thursday Salsa entry", async () => {
    const tx = await stateVenues("TX");
    expect(tx.find((v) => v.id === REMOVED_THURSDAY_SALSA)).toBeUndefined();
    expect(SEED_VENUES.some((v) => v.id === REMOVED_THURSDAY_SALSA)).toBe(false);
    const junctions = tx.filter((v) => v.organizer === "Swing Junction");
    expect(junctions.map((v) => v.id).sort()).toEqual([MONDAY, TUESDAY].sort());
    for (const v of junctions) {
      expect(v.schedule.daysOfWeek, v.id).toHaveLength(1);
      expect(v.schedule.daysOfWeek, v.id).not.toContain(4);
      expect(v.styles, v.id).not.toContain("Salsa");
      if (v.schedule.daysOfWeek.includes(1)) expect(v.styles, v.id).toEqual(["West Coast Swing"]);
    }
    expect(SEED_VENUES.filter((v) => v.organizer === "Swing Junction").map((v) => v.id).sort()).toEqual([MONDAY, TUESDAY].sort());
  });
});

describe("Other multi-night venues with different styles per night", () => {
  it("Nexus SLO: Monday is West Coast Swing only, Wednesday is Country Swing only", async () => {
    const mon = await byId("CA", "nexus-slo-trinity-hall-swing");
    expect(mon.schedule.daysOfWeek).toEqual([1]);
    expect(mon.styles).toEqual(["West Coast Swing"]);
    const wed = await byId("CA", "nexus-slo-trinity-hall-wednesday-country-swing");
    expect(wed.schedule.daysOfWeek).toEqual([3]);
    expect(wed.styles).toEqual(["Country Swing"]);
    const nexus = (await stateVenues("CA")).filter((v) => v.organizer.startsWith("Nexus SLO") && /Trinity Hall/.test(v.name));
    expect(nexus.map((v) => v.id).sort()).toEqual(["nexus-slo-trinity-hall-swing", "nexus-slo-trinity-hall-wednesday-country-swing"]);
  });

  it("FireHorse Saloon: Saturday West Coast Swing is separate, no Thursday Latin night", async () => {
    const sat = await byId("TX", "firehorse-saloon-saturday-wcs-stafford");
    expect(sat.schedule.daysOfWeek).toEqual([6]);
    expect(sat.styles).toContain("West Coast Swing");
    const other = await byId("TX", "firehorse-saloon-stafford");
    expect(other.schedule.daysOfWeek).toEqual([3, 5]);
    expect(other.styles).toEqual(["Country Swing"]);
    const firehorse = (await stateVenues("TX")).filter((v) => v.organizer === "FireHorse Saloon");
    expect(firehorse.map((v) => v.id).sort()).toEqual(["firehorse-saloon-saturday-wcs-stafford", "firehorse-saloon-stafford"]);
    for (const v of firehorse) {
      expect(v.schedule.daysOfWeek, v.id).not.toContain(4);
      if (!v.schedule.daysOfWeek.includes(6)) expect(v.styles, v.id).not.toContain("West Coast Swing");
    }
  });

  it("Scootin' Boots: Thursday carries the dedicated WCS, other nights are Country Swing only", async () => {
    const thu = await byId("AZ", "scootin-boots-thursday-wcs-country-swing-mesa");
    expect(thu.schedule.daysOfWeek).toEqual([4]);
    expect(thu.styles).toContain("West Coast Swing");
    const other = await byId("AZ", "scootin-boots-country-swing-mesa");
    expect(other.schedule.daysOfWeek).toEqual([1, 2, 3, 5, 6]);
    expect(other.styles).toEqual(["Country Swing"]);
    expect(other.styles).not.toContain("West Coast Swing");
    const scootin = (await stateVenues("AZ")).filter((v) => v.organizer === "Scootin' Boots Dance Hall");
    for (const v of scootin) {
      if (v.styles.includes("West Coast Swing")) expect(v.schedule.daysOfWeek, v.id).toEqual([4]);
    }
  });
});
