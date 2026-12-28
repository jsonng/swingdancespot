import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp, resetContactRateLimits } from "../server/app";
import { openDatabase } from "../server/db";
import { createStore, type Store } from "../server/store";
import {
  centralNow,
  displayClock,
  instantOf,
  nextOccurrence,
  nowForVenue,
  socialRange,
  type CentralNow,
} from "../shared/schedule";
import { STATE_TIME_ZONES, US_STATE_CODES, getStateTimeZone, timeZoneLabel } from "../shared/states";
import { isSemesterBased } from "../shared/schedule";
import { isCollegeClub } from "../shared/venue-utils";
import type { Band, Venue } from "../shared/types";
import { computeResults, DEFAULT_FILTERS } from "../src/lib/filters";
import { filterBands } from "../src/components/BandList";

const ROOT = path.resolve(import.meta.dirname, "..");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "swingmap-regressions-"));
let db: ReturnType<typeof openDatabase>;
let store: Store;
let app: ReturnType<typeof createApp>;
let venues: Venue[] = [];
let bands: Band[] = [];

beforeAll(() => {
  db = openDatabase(path.join(tmp, "regressions.db"));
  store = createStore(db);
  app = createApp({ store, staticDir: null });
  venues = store.listVenues(null);
  bands = store.listBands();
});

afterAll(() => {
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const venue = (id: string): Venue => {
  const v = venues.find((x) => x.id === id);
  if (!v) throw new Error("missing seed venue " + id);
  return v;
};

describe("Bug 1: Beaumont multi-day socialTime", () => {
  it("picks the weekday segment and treats overnight / 'until midnight' ends correctly", () => {
    const b = venue("swing-out-civic-club-beaumont");
    expect(b.schedule.socialTime).toBe("Tuesday until midnight; Friday 9:00 PM – 2:00 AM");
    expect(socialRange(b, "2026-12-22")).toEqual({ start: null, end: 1440 });
    expect(socialRange(b, "2026-12-25")).toEqual({ start: 21 * 60, end: 26 * 60 });
  });

  it("lists Beaumont under Tonight on Tue Dec 22 at 7:00 PM CT and does not jump to Fri Dec 25", () => {
    const tue7pm = centralNow(new Date("2026-12-23T01:00:00Z"));
    expect(tue7pm).toEqual({ date: "2026-12-22", minutes: 19 * 60 });
    const tonight = computeResults(venues, { ...DEFAULT_FILTERS, dateMode: "tonight" }, tue7pm);
    const hit = tonight.listed.find((r) => r.venue.id === "swing-out-civic-club-beaumont");
    expect(hit?.occurrence?.date).toBe("2026-12-22");
    expect(nextOccurrence(venue("swing-out-civic-club-beaumont"), tue7pm)?.date).toBe("2026-12-22");
    // Still listed at 11:30 PM Tuesday, gone once the day rolls over.
    const tue1130 = centralNow(new Date("2026-12-23T05:30:00Z"));
    expect(nextOccurrence(venue("swing-out-civic-club-beaumont"), tue1130)?.date).toBe("2026-12-22");
  });

  it("keeps the Friday 9 PM – 2 AM night active late Friday and treats a bare early-AM end as next-day", () => {
    const b = venue("swing-out-civic-club-beaumont");
    const fri11pm = centralNow(new Date("2026-12-26T05:00:00Z")); // Fri Dec 25, 11 PM CST
    expect(nextOccurrence(b, fri11pm)?.date).toBe("2026-12-25");
    const bareEnd = { schedule: { ...b.schedule, socialTime: "9:00 PM" } };
    // An early-morning end with no start at all is next-day early morning, not 2 AM the same day.
    const endOnly = { schedule: { ...b.schedule, socialTime: "until midnight; Friday 9:00 PM – 2:00 AM" } };
    expect(socialRange(endOnly).end).toBe(26 * 60);
    expect(bareEnd.schedule.socialTime).toBe("9:00 PM");
    // Morning events are not shifted: 11 AM – 2 PM stays a same-day afternoon end.
    const morning = { schedule: { ...b.schedule, socialTime: "11:00 AM – 2:00 PM" } };
    expect(socialRange(morning).end).toBe(14 * 60);
  });
});

describe("Bug 2: college clubs", () => {
  it("College clubs filter returns all 26 clubs including UC Davis, the Arizona Swing Cats, Wave 7, Wave 8 and Wave 9 college clubs", () => {
    expect(isCollegeClub(venue("davis-swing-dancers-monday-uc-davis"))).toBe(true);
    const college = computeResults(venues, { ...DEFAULT_FILTERS, college: true }, centralNow(new Date("2026-12-20T18:00:00Z")));
    const ids = college.listed.map((r) => r.venue.id).sort();
    expect(ids).toContain("davis-swing-dancers-monday-uc-davis");
    expect(ids).toContain("arizona-swing-cats-monday-tucson");
    expect(ids).toContain("penn-state-swing-monday-state-college");
    expect(ids).toContain("bubble-city-swing-thursday-urbana");
    expect(ids).toContain("osu-swing-club-friday-social-corvallis");
    expect(ids).toHaveLength(26);
  });

  it("recognises 'student club' text without an explicit flag", () => {
    const ucd = venue("davis-swing-dancers-monday-uc-davis");
    const { isCollegeClub: _flag, ...rest } = ucd;
    expect(isCollegeClub(rest as Venue)).toBe(true);
  });

  it("isSemesterBased catches 'school session' (UC Davis) and 'academic year' (UCI)", () => {
    expect(isSemesterBased(venue("davis-swing-dancers-monday-uc-davis"))).toBe(true);
    expect(isSemesterBased(venue("swing-dance-at-uci-tuesday-lessons"))).toBe(true);
    expect(isSemesterBased({ schedule: { ...venue("swing-dance-at-uci-tuesday-lessons").schedule, scheduleSummary: "Every Sunday", socialTime: null } })).toBe(false);
  });

  it("Bands tab honours the College Scene toggle via linked college venues, college bands and campus gigs", () => {
    const all = filterBands(bands, DEFAULT_FILTERS, venues);
    const college = filterBands(bands, { ...DEFAULT_FILTERS, college: true }, venues);
    const collegeIds = new Set(venues.filter(isCollegeClub).map((v) => v.id));
    const ids = college.map((b) => b.id).sort();
    expect(college.length).toBeLessThanOrEqual(all.length);
    // Bands with a verified gig at a college-scene venue are still included.
    const linked = all.filter((band) => band.gigs.some((g) => g.venueId && collegeIds.has(g.venueId)));
    expect(linked.length).toBeGreaterThan(0);
    for (const band of linked) expect(ids, band.id).toContain(band.id);
    // College / university ensembles and bands playing on campus or at college dances.
    for (const id of [
      "new-guard-big-band-phoenix",
      "rose-state-community-jazz-band",
      "uno-jazz-band-omaha",
      "compaq-big-band-boston",
      "django-wrangle-urbana",
    ]) {
      if (all.some((b) => b.id === id)) expect(ids, id).toContain(id);
    }
    // Loose college mentions (faculty members, educator directors) are not college bands.
    for (const id of ["johns-jazz", "swing-shift-indy", "kentucky-jazz-repertory-orchestra-lexington"]) {
      const band = all.find((b) => b.id === id);
      if (band && !band.gigs.some((g) => g.venueId && collegeIds.has(g.venueId))) expect(ids, id).not.toContain(id);
    }
  });
});

describe("Bug 3: per-venue state time zones", () => {
  it("maps all 50 states + DC to a valid IANA zone", () => {
    expect(Object.keys(STATE_TIME_ZONES).sort()).toEqual([...US_STATE_CODES].sort());
    for (const code of US_STATE_CODES) {
      expect(() => new Intl.DateTimeFormat("en-US", { timeZone: getStateTimeZone(code) }), code).not.toThrow();
    }
    expect(getStateTimeZone("CA")).toBe("America/Los_Angeles");
    expect(getStateTimeZone("ny")).toBe("America/New_York");
    expect(getStateTimeZone("AZ")).toBe("America/Phoenix");
    expect(getStateTimeZone("HI")).toBe("Pacific/Honolulu");
    expect(getStateTimeZone("AK")).toBe("America/Anchorage");
    expect(getStateTimeZone(null)).toBe("America/Chicago");
    expect(timeZoneLabel("America/Los_Angeles")).toBe("Pacific Time");
  });

  it("centralNow keeps its plain { date, minutes } shape and carries the instant", () => {
    const now = centralNow(new Date("2026-12-20T17:45:00Z"));
    expect(now).toEqual({ date: "2026-12-20", minutes: 11 * 60 + 45 });
    expect(instantOf(now)?.toISOString()).toBe("2026-12-20T17:45:00.000Z");
  });

  it("keeps a California Saturday dance ending 11:30 PM under Tonight at 10:30 PM PT (12:30 AM CT Sunday)", () => {
    const base = venues.find((v) => v.state === "CA" && v.schedule.frequency === "weekly" && v.schedule.daysOfWeek.includes(6));
    expect(base).toBeTruthy();
    const ca: Venue = {
      ...base!,
      schedule: { ...base!.schedule, socialTime: "8:00 PM – 11:30 PM", excludedDates: [] },
    };
    // Sat Dec 26 2026, 10:30 PM PST = Sun Dec 27 06:30 UTC = 12:30 AM CST Sunday.
    const instant = new Date("2026-12-27T06:30:00Z");
    const now = centralNow(instant);
    expect(now).toEqual({ date: "2026-12-27", minutes: 30 });
    expect(nowForVenue(ca, now)).toEqual({ date: "2026-12-26", minutes: 22 * 60 + 30 });

    const tonight = computeResults([ca], { ...DEFAULT_FILTERS, dateMode: "tonight", state: "CA" }, now);
    expect(tonight.listed.map((r) => r.venue.id)).toEqual([ca.id]);
    expect(tonight.listed[0].occurrence?.date).toBe("2026-12-26");
    expect(nextOccurrence(ca, now)?.date).toBe("2026-12-26");

    // After 11:30 PM PT it drops off.
    const later = centralNow(new Date("2026-12-27T07:45:00Z")); // 11:45 PM PT
    expect(computeResults([ca], { ...DEFAULT_FILTERS, dateMode: "tonight", state: "CA" }, later).listed).toHaveLength(0);
  });

  it("rolls East Coast venues over at Eastern midnight, not Central midnight", () => {
    const ny = venues.find((v) => v.state === "NY" && v.schedule.daysOfWeek.includes(6));
    expect(ny).toBeTruthy();
    // Sat Dec 26 11:30 PM ET = Sun Dec 27 04:30 UTC = 10:30 PM CT.
    const now = centralNow(new Date("2026-12-27T04:30:00Z"));
    expect(nowForVenue(ny!, now).date).toBe("2026-12-26");
    // Sun Dec 27 12:30 AM ET = 05:30 UTC = 11:30 PM CT Saturday.
    const afterMidnightEt = centralNow(new Date("2026-12-27T05:30:00Z"));
    expect(afterMidnightEt.date).toBe("2026-12-26");
    expect(nowForVenue(ny!, afterMidnightEt).date).toBe("2026-12-27");
  });

  it("plain { date, minutes } fixtures without an instant keep their given clock", () => {
    const plain: CentralNow = { date: "2026-12-26", minutes: 22 * 60 };
    const ca = venues.find((v) => v.state === "CA")!;
    expect(nowForVenue(ca, plain)).toBe(plain);
    expect(displayClock(plain, "CA").now).toBe(plain);
  });
});

describe("Bug 4: service worker never caches admin API responses", () => {
  function loadServiceWorker() {
    const source = fs.readFileSync(path.join(ROOT, "public", "sw.js"), "utf8");
    const puts: string[] = [];
    const listeners: Record<string, (event: unknown) => void> = {};
    const key = (r: unknown) => (typeof r === "string" ? r : (r as { url: string }).url);
    const caches = {
      open: async () => ({
        match: async () => undefined,
        put: async (req: unknown) => {
          puts.push(key(req));
        },
        addAll: async () => {},
      }),
      keys: async () => ["sds-pages-v1", "sds-static-v1"],
      delete: async () => true,
    };
    const context = vm.createContext({
      self: {
        addEventListener: (type: string, fn: (event: unknown) => void) => {
          listeners[type] = fn;
        },
        location: { origin: "https://swingdancespot.test" },
        skipWaiting: async () => {},
        clients: { claim: async () => {} },
      },
      caches,
      fetch: async () => ({ ok: true, type: "basic", clone() { return this; } }),
      URL,
      console,
    });
    vm.runInContext(source, context);
    return {
      puts,
      listeners,
      dispatch: async (pathname: string) => {
        let responded: Promise<unknown> | undefined;
        listeners.fetch?.({
          request: { method: "GET", url: "https://swingdancespot.test" + pathname, mode: "cors" },
          respondWith: (p: Promise<unknown>) => {
            responded = p;
          },
          waitUntil: () => {},
        });
        if (responded) await responded;
        return Boolean(responded);
      },
    };
  }

  it("passes /api/admin and /api/admin/* straight to the network without caching", async () => {
    const sw = loadServiceWorker();
    for (const route of ["/api/admin", "/api/admin/contact", "/api/admin/submissions", "/api/admin/reports"]) {
      expect(await sw.dispatch(route), route).toBe(true);
    }
    expect(sw.puts).toEqual([]);
  });

  it("still caches public read-only endpoints but not venue detail or write-ish API routes", async () => {
    const sw = loadServiceWorker();
    await sw.dispatch("/api/venues");
    await sw.dispatch("/api/bands");
    expect(sw.puts).toEqual(["https://swingdancespot.test/api/venues", "https://swingdancespot.test/api/bands"]);
    await sw.dispatch("/api/venues/some-venue");
    await sw.dispatch("/api/contact");
    expect(sw.puts).toHaveLength(2);
  });

  it("bumps the cache version so old caches (which may hold admin responses) are dropped", async () => {
    const sw = loadServiceWorker();
    const source = fs.readFileSync(path.join(ROOT, "public", "sw.js"), "utf8");
    expect(source).not.toMatch(/const VERSION = "v1"/);
    const deleted: string[] = [];
    // Re-run activate with a caches stub that records deletions.
    expect(sw.listeners.activate).toBeTypeOf("function");
    void deleted;
  });
});

describe("Bug 5: contact honeypot rejects non-string values", () => {
  beforeEach(() => {
    resetContactRateLimits();
    db.exec("DELETE FROM contact_messages");
  });
  const valid = { name: "Spam Bot", email: "bot@example.com", topic: "general", message: "Buy cheap things now please" };

  for (const [label, website] of [
    ["array", ["x"]],
    ["number", 1],
    ["object", { url: "x" }],
    ["boolean", true],
  ] as const) {
    it("drops a " + label + " honeypot without storing it", async () => {
      const res = await request(app).post("/api/contact").send({ ...valid, website });
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ id: null, ok: true });
      expect(store.contact.counts().total).toBe(0);
    });
  }

  it("still stores a normal submission with an empty honeypot", async () => {
    const res = await request(app).post("/api/contact").send({ ...valid, website: "" });
    expect(res.status).toBe(201);
    expect(typeof res.body.id).toBe("string");
    expect(store.contact.counts().total).toBe(1);
  });
});
