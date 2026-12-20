import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../server/app";
import { openDatabase } from "../server/db";
import { createStore } from "../server/store";
import {
  browseUrl,
  computeStats,
  normalizeMetro,
  STATEWIDE_STATES,
  venueMonthlyNights,
  type StatsResponse,
} from "../shared/stats";
import type { Band, Schedule, VenueRecord } from "../shared/types";

let seq = 0;
function venue(p: Omit<Partial<VenueRecord>, "schedule"> & { schedule?: Partial<Schedule> } = {}): VenueRecord {
  seq += 1;
  return {
    id: "v" + seq,
    name: "Venue " + seq,
    organizer: "Org",
    city: "Austin",
    metro: "Austin",
    state: "TX",
    address: "",
    lat: 30,
    lng: -97,
    venueType: "hall",
    sizeTier: "medium",
    crowdSizeLabel: null,
    floorType: null,
    styles: ["Lindy Hop"],
    musicType: "dj",
    musicNotes: null,
    beginnerLesson: false,
    lessonNotes: null,
    coverCharge: null,
    ageLimit: null,
    parkingNotes: null,
    website: null,
    calendarUrl: null,
    sourcePlatform: "test",
    lastVerified: "2026-12-20",
    youtubeVideos: [],
    description: null,
    ...p,
    schedule: {
      frequency: "weekly",
      daysOfWeek: [4],
      lessonTime: null,
      socialTime: null,
      scheduleSummary: "",
      ...(p.schedule ?? {}),
    },
  } as VenueRecord;
}

function band(p: Partial<Band> = {}): Band {
  seq += 1;
  return {
    id: "b" + seq,
    name: "Band " + seq,
    city: "Austin",
    metro: "Austin",
    state: "TX",
    styles: [],
    subgenre: "",
    bio: null,
    members: [],
    website: null,
    instagram: null,
    gigs: [],
    sourceUrl: null,
    lastVerified: null,
    ...p,
  };
}

describe("stats scoring math", () => {
  it("estimates monthly dance nights by frequency", () => {
    expect(venueMonthlyNights(venue({ schedule: { frequency: "weekly", daysOfWeek: [2, 5] } }))).toBeCloseTo(8.66);
    expect(venueMonthlyNights(venue({ schedule: { frequency: "weekly", daysOfWeek: [] } }))).toBeCloseTo(4.33);
    expect(venueMonthlyNights(venue({ schedule: { frequency: "monthly", weekOfMonth: [1, 3] } }))).toBe(2);
    expect(venueMonthlyNights(venue({ schedule: { frequency: "monthly" } }))).toBe(1);
    expect(venueMonthlyNights(venue({ schedule: { frequency: "select_dates" } }))).toBe(0.5);
  });

  it("gives a perfect scene (nearly) full marks and keeps every pillar within bounds", () => {
    const venues = Array.from({ length: 20 }, (_, i) =>
      venue({
        sizeTier: "large",
        musicType: "live_band",
        beginnerLesson: true,
        styles: ["Lindy Hop", "East Coast Swing", "West Coast Swing", "Balboa", "Blues", "Country Swing"],
        schedule: { frequency: "weekly", daysOfWeek: [i % 7] },
      }),
    );
    const bands = Array.from({ length: 12 }, () => band());
    const [scene] = computeStats(venues, bands).metros;
    expect(scene.pillars.rhythm).toBe(25);
    expect(scene.pillars.liveMusic).toBe(20);
    expect(scene.pillars.days).toBe(15);
    expect(scene.pillars.styles).toBe(15);
    expect(scene.pillars.scale).toBe(15);
    expect(scene.pillars.beginner).toBe(10);
    expect(scene.score).toBe(100);
  });

  it("log-scales volume with diminishing returns and never exceeds the pillar max", () => {
    const mk = (n: number) => Array.from({ length: n }, () => venue({ schedule: { frequency: "weekly", daysOfWeek: [1] } }));
    const r = (n: number) => computeStats(mk(n), []).metros[0]?.pillars.rhythm ?? 0;
    const one = r(1);
    const four = r(4);
    const eight = r(8);
    expect(four).toBeGreaterThan(one);
    expect(eight).toBeGreaterThan(four);
    expect(eight - four).toBeLessThan(four - one);
    expect(r(40)).toBeLessThanOrEqual(25);
    // Exact formula: 25 * ln(1 + nights) / ln(61), capped.
    const nights = 4 * 4.33;
    expect(four).toBeCloseTo(25 * Math.min(1, Math.log(1 + nights) / Math.log(61)), 1);
  });

  it("scores monthly-only nights at half weight for day coverage", () => {
    const weekly = computeStats(
      [1, 2, 3].map(() => venue({ schedule: { frequency: "weekly", daysOfWeek: [1] } })),
      [],
    ).metros[0];
    const monthly = computeStats(
      [venue({ schedule: { frequency: "monthly", daysOfWeek: [1] } }), venue({ schedule: { frequency: "monthly", daysOfWeek: [4] } }), venue({ schedule: { frequency: "monthly", daysOfWeek: [4] } })],
      [],
    ).metros[0];
    expect(weekly.pillars.days).toBeCloseTo((1 / 7) * 15, 1);
    expect(monthly.pillars.days).toBeCloseTo((0.5 * 2 / 7) * 15, 1);
  });

  it("weights live music: live_band 1.0, both 0.6, dj 0", () => {
    const s = computeStats([venue({ musicType: "live_band" }), venue({ musicType: "both" }), venue({ musicType: "dj" })], []).metros[0];
    expect(s.pillars.liveMusicVenueShare).toBeCloseTo((1.6 / 3) * 10, 1);
    expect(s.liveShare).toBeCloseTo(1.6 / 3, 3);
  });
});

describe("metro and state grouping", () => {
  it("normalizes DFW band metros to Dallas-Fort Worth", () => {
    expect(normalizeMetro("DFW")).toBe("Dallas-Fort Worth");
    expect(normalizeMetro("Dallas/Fort Worth")).toBe("Dallas-Fort Worth");
    const venues = [1, 2, 3].map(() => venue({ metro: "Dallas-Fort Worth", city: "Dallas" }));
    const s = computeStats(venues, [band({ metro: "DFW" }), band({ metro: "DFW" })]);
    expect(s.metros).toHaveLength(1);
    expect(s.metros[0].name).toBe("Dallas-Fort Worth");
    expect(s.metros[0].bandCount).toBe(2);
  });

  it("joins Washington, DC across DC/MD/VA into one metro with its bands", () => {
    const venues = [
      venue({ metro: "Washington, DC", state: "DC" }),
      venue({ metro: "Washington, DC", state: "MD" }),
      venue({ metro: "Washington, DC", state: "MD" }),
      venue({ metro: "Washington, DC", state: "VA" }),
    ];
    const s = computeStats(venues, [band({ metro: "Washington, DC", state: "DC" })]);
    expect(s.metros).toHaveLength(1);
    expect(s.metros[0].venueCount).toBe(4);
    expect(s.metros[0].bandCount).toBe(1);
    expect(s.metros[0].states.sort()).toEqual(["DC", "MD", "VA"]);
    expect(s.metros[0].filterState).toBeNull();
    expect(browseUrl(s.metros[0])).toBe("/?metro=Washington%2C+DC&view=list");
    // States stay separate.
    expect(s.states.map((x) => x.key).sort()).toEqual(["DC", "MD", "VA"]);
  });

  it("ranks only metros with 3+ venues; 1–2 venue towns go to emerging", () => {
    const venues = [
      ...[1, 2, 3].map(() => venue({ metro: "Austin" })),
      venue({ metro: "Tyler" }),
      venue({ metro: "Tyler" }),
      venue({ metro: "El Paso" }),
    ];
    const s = computeStats(venues, []);
    expect(s.metros.map((m) => m.name)).toEqual(["Austin"]);
    expect(s.emergingMetros.map((m) => m.name)).toEqual(["Tyler", "El Paso"]);
  });

  it("classifies state coverage as statewide (CA, TX) vs major_metro", () => {
    expect([...STATEWIDE_STATES].sort()).toEqual(["CA", "FL", "MN", "NC", "TN", "TX"]);
    const s = computeStats(
      [venue({ state: "CA", metro: "San Diego" }), venue({ state: "TX" }), venue({ state: "NY", metro: "New York City" })],
      [],
    );
    const cov = Object.fromEntries(s.states.map((x) => [x.key, x.coverage]));
    expect(cov).toEqual({ CA: "statewide", TX: "statewide", NY: "major_metro" });
  });

  it("uses higher state caps than metro caps", () => {
    const venues = Array.from({ length: 20 }, () => venue({ schedule: { frequency: "weekly", daysOfWeek: [5] } }));
    const s = computeStats(venues, []);
    expect(s.states[0].pillars.rhythm).toBeLessThan(s.metros[0].pillars.rhythm);
  });

  it("builds a nationwide summary", () => {
    const s = computeStats(
      [venue({ schedule: { daysOfWeek: [6] } }), venue({ schedule: { daysOfWeek: [6] } }), venue({ musicType: "live_band" })],
      [band()],
    );
    expect(s.summary.venues).toBe(3);
    expect(s.summary.bands).toBe(1);
    expect(s.summary.busiestNight?.label).toBe("Saturday");
    expect(s.summary.musicSplit).toEqual({ live_band: 1, both: 0, dj: 2 });
    expect(s.summary.nightsOfWeek).toHaveLength(7);
  });
});

describe("GET /api/stats", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sds-stats-"));
  const db = openDatabase(path.join(tmp, "stats.db"));
  const app = createApp({ store: createStore(db), staticDir: null });
  afterAll(() => {
    db.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  });

  it("returns live rankings for approved venues and bands", async () => {
    const res = await request(app).get("/api/stats");
    expect(res.status).toBe(200);
    const body = res.body as StatsResponse;
    expect(body.summary.venues).toBeGreaterThanOrEqual(194);
    expect(body.summary.bands).toBeGreaterThanOrEqual(74);
    expect(body.metros.every((m) => m.venueCount >= 3)).toBe(true);
    expect(body.emergingMetros.every((m) => m.venueCount < 3)).toBe(true);
    const dfw = body.metros.find((m) => m.name === "Dallas-Fort Worth");
    expect(dfw?.bandCount).toBe(2);
    const dc = body.metros.find((m) => m.name === "Washington, DC");
    expect(dc?.venueCount).toBe(8);
    expect(dc?.bandCount).toBe(4);
    for (const s of [...body.metros, ...body.states]) {
      expect(s.score).toBeGreaterThanOrEqual(0);
      expect(s.score).toBeLessThanOrEqual(100);
    }
  });
});
