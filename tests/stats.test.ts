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
  EMPTY_STATS_FILTERS,
  filterStatsBands,
  filterStatsVenues,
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
    expect([...STATEWIDE_STATES].sort()).toEqual(["AL", "AR", "AZ", "CA", "CO", "CT", "DC", "FL", "GA", "IA", "ID", "IL", "IN", "KS", "KY", "LA", "MA", "MD", "ME", "MI", "MN", "MO", "NC", "NE", "NJ", "NM", "NV", "NY", "OH", "OK", "OR", "PA", "RI", "SC", "TN", "TX", "UT", "VA", "WA", "WI", "WV"]);
    const s = computeStats(
      [venue({ state: "CA", metro: "San Diego" }), venue({ state: "TX" }), venue({ state: "NY", metro: "New York City" })],
      [],
    );
    const cov = Object.fromEntries(s.states.map((x) => [x.key, x.coverage]));
    expect(cov).toEqual({ CA: "statewide", TX: "statewide", NY: "statewide" });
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
    expect(dc?.venueCount).toBe(9);
    expect(dc?.bandCount).toBe(4);
    for (const s of [...body.metros, ...body.states]) {
      expect(s.score).toBeGreaterThanOrEqual(0);
      expect(s.score).toBeLessThanOrEqual(100);
    }
  });
});

describe("per-scene breakdowns", () => {
  const venues = [
    venue({ metro: "Austin", schedule: { frequency: "weekly", daysOfWeek: [2, 5] }, musicType: "live_band", styles: ["Lindy Hop", "Balboa"] }),
    venue({ metro: "Austin", schedule: { frequency: "weekly", daysOfWeek: [5] }, musicType: "both", styles: ["Lindy Hop", "lindy hop"] }),
    venue({ metro: "Austin", schedule: { frequency: "monthly", daysOfWeek: [0], weekOfMonth: [2] }, musicType: "dj", styles: ["West Coast Swing"] }),
    venue({ metro: "Austin", schedule: { frequency: "select_dates", daysOfWeek: [5] }, musicType: "dj", styles: ["Blues"] }),
    venue({ metro: "Houston", state: "TX", city: "Houston", schedule: { frequency: "weekly", daysOfWeek: [6] }, musicType: "dj", styles: ["West Coast Swing"] }),
    venue({ metro: "Houston", state: "TX", city: "Houston", schedule: { frequency: "monthly", daysOfWeek: [6] }, musicType: "live_band", styles: ["West Coast Swing"] }),
    venue({ metro: "Houston", state: "TX", city: "Houston", schedule: { frequency: "weekly", daysOfWeek: [1] }, musicType: "dj", styles: ["Country Swing"] }),
  ];

  it("adds weeklyVenueCount, nightsOfWeek, musicSplit and topStyles to every metro", () => {
    const s = computeStats(venues, []);
    const austin = s.metros.find((m) => m.name === "Austin")!;
    expect(austin.weeklyVenueCount).toBe(2);
    expect(austin.nightsOfWeek).toHaveLength(7);
    expect(austin.nightsOfWeek.map((n) => n.label)).toEqual(["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]);
    expect(austin.nightsOfWeek.map((n) => n.count)).toEqual([1, 0, 1, 0, 0, 3, 0]);
    expect(austin.musicSplit).toEqual({ live_band: 1, both: 1, dj: 2 });
    expect(austin.topStyles[0]).toEqual({ style: "Lindy Hop", venues: 2 });
    expect(austin.topStyles.map((t) => t.style).sort()).toEqual(["Balboa", "Blues", "Lindy Hop", "West Coast Swing"]);

    const houston = s.metros.find((m) => m.name === "Houston")!;
    expect(houston.weeklyVenueCount).toBe(2);
    expect(houston.nightsOfWeek[6].count).toBe(2);
    expect(houston.musicSplit).toEqual({ live_band: 1, both: 0, dj: 2 });
  });

  it("adds the same per-scene breakdowns to every state, including emerging metros", () => {
    const s = computeStats([...venues, venue({ metro: "Tyler", city: "Tyler", schedule: { frequency: "weekly", daysOfWeek: [3] } })], []);
    const tx = s.states.find((x) => x.key === "TX")!;
    expect(tx.weeklyVenueCount).toBe(5);
    expect(tx.nightsOfWeek).toHaveLength(7);
    expect(tx.nightsOfWeek[5].count).toBe(3);
    expect(tx.musicSplit).toEqual({ live_band: 2, both: 1, dj: 5 });
    expect(tx.topStyles.reduce((sum, t) => sum + t.venues, 0)).toBeGreaterThanOrEqual(tx.venueCount);
    expect(s.emergingMetros.map((m) => m.name)).toEqual(["Tyler"]);
    expect(s.emergingMetros[0].weeklyVenueCount).toBe(1);
    expect(s.emergingMetros[0].nightsOfWeek[3].count).toBe(1);
  });

  it("keeps the vitality score independent of the new display fields", () => {
    const s = computeStats(venues, []);
    const austin = s.metros.find((m) => m.name === "Austin")!;
    const sum =
      austin.pillars.rhythm + austin.pillars.liveMusic + austin.pillars.days + austin.pillars.styles + austin.pillars.scale + austin.pillars.beginner;
    expect(Math.abs(austin.score - sum)).toBeLessThanOrEqual(0.31); // pillars rounded to 1 decimal individually
  });

  it("serves per-scene breakdowns from GET /api/stats", async () => {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "sds-stats-scene-"));
    const db = openDatabase(path.join(tmp, "stats.db"));
    try {
      const app = createApp({ store: createStore(db), staticDir: null });
      const res = await request(app).get("/api/stats");
      const body = res.body as StatsResponse;
      for (const scene of [...body.metros, ...body.emergingMetros, ...body.states]) {
        expect(Number.isInteger(scene.weeklyVenueCount)).toBe(true);
        expect(scene.weeklyVenueCount).toBeLessThanOrEqual(scene.venueCount);
        expect(scene.nightsOfWeek).toHaveLength(7);
        const split = scene.musicSplit;
        expect(split.live_band + split.both + split.dj + (split.unknown ?? 0)).toBe(scene.venueCount);
        expect(scene.topStyles.length).toBeGreaterThan(0);
        expect(scene.topStyles.length).toBeLessThanOrEqual(6);
      }
      const austin = body.metros.find((m) => m.name === "Austin");
      expect(austin).toBeDefined();
      expect(austin!.weeklyVenueCount).toBeGreaterThan(0);
    } finally {
      db.close();
      fs.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("stats filter bar", () => {
  const venues = [
    venue({ metro: "Austin", styles: ["Lindy Hop"], musicType: "live_band", schedule: { frequency: "weekly", daysOfWeek: [5] } }),
    venue({ metro: "Austin", styles: ["West Coast Swing"], musicType: "dj", schedule: { frequency: "weekly", daysOfWeek: [2] } }),
    venue({ metro: "Austin", styles: ["Lindy Hop"], musicType: "both", schedule: { frequency: "monthly", daysOfWeek: [5] }, isCollegeClub: true }),
    venue({ metro: "San Diego", state: "CA", city: "San Diego", styles: ["Lindy Hop"], musicType: "dj", schedule: { daysOfWeek: [5] } }),
    venue({ metro: "Washington, DC", state: "MD", city: "Glen Echo", styles: ["Balboa"], musicType: "live_band", schedule: { daysOfWeek: [6] } }),
    venue({ metro: "Washington, DC", state: "VA", city: "Arlington", styles: ["Balboa"], musicType: "dj", schedule: { daysOfWeek: [6] } }),
  ];
  const bands = [
    band({ metro: "Austin", styles: ["Lindy Hop"] }),
    band({ metro: "DFW", city: "Dallas", styles: ["West Coast Swing"] }),
    band({ metro: "San Diego", state: "CA", city: "San Diego", styles: ["Lindy Hop"] }),
  ];
  const f = (p: Partial<typeof EMPTY_STATS_FILTERS>) => ({ ...EMPTY_STATS_FILTERS, ...p });

  it("returns everything with empty filters", () => {
    expect(filterStatsVenues(venues, EMPTY_STATS_FILTERS)).toHaveLength(venues.length);
    expect(filterStatsBands(bands, EMPTY_STATS_FILTERS, venues)).toHaveLength(bands.length);
  });

  it("filters by state and by metro (cross-state metros stay together)", () => {
    expect(filterStatsVenues(venues, f({ state: "TX" }))).toHaveLength(3);
    const dc = filterStatsVenues(venues, f({ metro: "Washington, DC" }));
    expect(dc).toHaveLength(2);
    expect(filterStatsBands(bands, f({ state: "CA" }), venues).map((b) => b.metro)).toEqual(["San Diego"]);
  });

  it("filters by style, music (Live band / DJ include both), day and college clubs", () => {
    expect(filterStatsVenues(venues, f({ styles: ["West Coast Swing"] }))).toHaveLength(1);
    expect(filterStatsVenues(venues, f({ music: ["live_band"] }))).toHaveLength(3);
    expect(filterStatsVenues(venues, f({ music: ["dj"] }))).toHaveLength(4);
    expect(filterStatsVenues(venues, f({ day: 5 }))).toHaveLength(3);
    expect(filterStatsVenues(venues, f({ college: true }))).toHaveLength(1);
  });

  it("drops bands for DJ-only music and keeps bands only in scenes with matching venues", () => {
    const djVenues = filterStatsVenues(venues, f({ music: ["dj"] }));
    expect(filterStatsBands(bands, f({ music: ["dj"] }), djVenues)).toHaveLength(0);
    const collegeVenues = filterStatsVenues(venues, f({ college: true }));
    expect(filterStatsBands(bands, f({ college: true }), collegeVenues).map((b) => b.metro)).toEqual(["Austin"]);
  });

  it("recomputes per-scene breakdowns on the filtered subset", () => {
    const filters = f({ day: 5 });
    const fv = filterStatsVenues(venues, filters);
    const s = computeStats(fv, filterStatsBands(bands, filters, fv));
    const austin = [...s.metros, ...s.emergingMetros].find((m) => m.name === "Austin")!;
    expect(austin.venueCount).toBe(2);
    expect(austin.nightsOfWeek[5].count).toBe(2);
    expect(austin.nightsOfWeek[2].count).toBe(0);
  });
});
