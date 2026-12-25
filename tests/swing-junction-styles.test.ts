import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../server/app";
import { openDatabase, SEED_VENUES } from "../server/db";
import { createStore } from "../server/store";

/**
 * Regression: Swing Junction (New Braunfels) was one venue covering Mon + Tue + Thu with the
 * combined styles [Lindy Hop, East Coast Swing, West Coast Swing]. Cards show the venue-level
 * styles, so the Monday West Coast Swing night displayed "Lindy Hop" and "East Coast Swing".
 * Each Swing Junction night is now its own entry with only that night's styles.
 */
const MONDAY = "swing-junction-new-braunfels";
const TUESDAY = "swing-junction-tuesday-swing-lindy-new-braunfels";
const THURSDAY = "swing-junction-thursday-salsa-new-braunfels";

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

async function txVenues() {
  const res = await request(app).get("/api/venues?state=TX");
  expect(res.status).toBe(200);
  return res.body.venues as { id: string; name: string; styles: string[]; schedule: { daysOfWeek: number[]; scheduleSummary: string } }[];
}

describe("Swing Junction Monday/Tuesday styles", () => {
  it("lists Monday as West Coast Swing only", async () => {
    const monday = (await txVenues()).find((v) => v.id === MONDAY);
    expect(monday).toBeDefined();
    expect(monday!.schedule.daysOfWeek).toEqual([1]);
    expect(monday!.styles).toEqual(["West Coast Swing"]);
    expect(monday!.styles).not.toContain("East Coast Swing");
    expect(monday!.styles).not.toContain("Lindy Hop");
  });

  it("lists Tuesday as Lindy Hop & East Coast Swing, without West Coast Swing", async () => {
    const tuesday = (await txVenues()).find((v) => v.id === TUESDAY);
    expect(tuesday).toBeDefined();
    expect(tuesday!.schedule.daysOfWeek).toEqual([2]);
    expect(tuesday!.styles).toEqual(["Lindy Hop", "East Coast Swing"]);
    expect(tuesday!.styles).not.toContain("West Coast Swing");
  });

  it("keeps Thursday Salsa separate from the swing nights", async () => {
    const thursday = (await txVenues()).find((v) => v.id === THURSDAY);
    expect(thursday).toBeDefined();
    expect(thursday!.schedule.daysOfWeek).toEqual([4]);
    expect(thursday!.styles).toEqual(["Salsa"]);
  });

  it("never puts East Coast Swing or Lindy Hop on a Swing Junction entry that includes Monday", async () => {
    const junctions = (await txVenues()).filter((v) => /swing junction/i.test(v.name) && v.id !== "rhythm-junction-monday-lindy");
    expect(junctions.length).toBeGreaterThanOrEqual(2);
    for (const v of junctions) {
      // Each entry covers exactly one night, so its styles can only describe that night.
      expect(v.schedule.daysOfWeek, v.id).toHaveLength(1);
      if (v.schedule.daysOfWeek.includes(1)) {
        expect(v.styles, v.id).toEqual(["West Coast Swing"]);
      }
    }
    const seedJunctions = SEED_VENUES.filter((v) => v.organizer === "Swing Junction");
    expect(seedJunctions.map((v) => v.id).sort()).toEqual([MONDAY, THURSDAY, TUESDAY].sort());
  });
});
