import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "../server/app";
import { openDatabase, SEED_VENUES } from "../server/db";
import { createStore } from "../server/store";
import type { Venue } from "../shared/types";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "swingmap-test-"));
const dbFile = path.join(tmp, "test.db");
const CLIENT = "test-client-0001";
const OTHER = "test-client-0002";

let db = openDatabase(dbFile);
let app = createApp({ store: createStore(db) });

function reopen() {
  db.close();
  db = openDatabase(dbFile);
  app = createApp({ store: createStore(db) });
}

const validSubmission = {
  name: "Waco Swing Night",
  organizer: "Heart of Texas Swing",
  city: "Waco",
  address: "123 Austin Ave, Waco, TX 76701",
  venueType: "hall",
  sizeTier: "small",
  frequency: "monthly",
  daysOfWeek: [5],
  weekOfMonth: [3, 1],
  lessonStart: "19:30",
  lessonEnd: "20:00",
  socialStart: "20:00",
  socialEnd: "23:00",
  styles: ["Lindy Hop", "East Coast Swing"],
  musicType: "dj",
  beginnerLesson: true,
  coverCharge: "$5",
  website: "example.org/waco-swing",
  youtubeUrl: "https://youtu.be/j0okQaY8pyc",
};

beforeAll(() => {
  expect(SEED_VENUES.length).toBeGreaterThanOrEqual(29);
});

afterAll(() => {
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("GET /api/venues", () => {
  it("returns all seed venues with their dataset fields untouched", async () => {
    const res = await request(app).get("/api/venues").set("x-client-id", CLIENT).expect(200);
    const venues = res.body.venues as Venue[];
    expect(venues).toHaveLength(SEED_VENUES.length);
    for (const seed of SEED_VENUES) {
      const served = venues.find((v) => v.id === seed.id)!;
      // `bands` is attached by the API from the swing-band tables, not part of the seed record.
      const { origin, submittedAt, community, bands: _bands, ...record } = served;
      expect(origin).toBe("seed");
      expect(submittedAt).toBeNull();
      expect(community.confirmCount).toBe(0);
      expect(record).toEqual(seed);
    }
  });

  it("404s unknown venues and unknown API routes", async () => {
    await request(app).get("/api/venues/nope").expect(404);
    await request(app).get("/api/nothing-here").expect(404);
  });
});

describe("community confirmations and tags", () => {
  const id = "austin-swing-syndicate-thursday";

  it("requires a client id for writes", async () => {
    await request(app).post(`/api/venues/${id}/confirm`).expect(400);
  });

  it("counts one confirmation per client per day and persists across restarts", async () => {
    const first = await request(app).post(`/api/venues/${id}/confirm`).set("x-client-id", CLIENT).expect(200);
    expect(first.body.alreadyConfirmed).toBe(false);
    expect(first.body.community.confirmCount).toBe(1);
    const again = await request(app).post(`/api/venues/${id}/confirm`).set("x-client-id", CLIENT).expect(200);
    expect(again.body.alreadyConfirmed).toBe(true);
    expect(again.body.community.confirmCount).toBe(1);
    await request(app).post(`/api/venues/${id}/confirm`).set("x-client-id", OTHER).expect(200);

    reopen();
    const res = await request(app).get(`/api/venues/${id}`).set("x-client-id", CLIENT).expect(200);
    expect(res.body.venue.community.confirmCount).toBe(2);
    expect(res.body.venue.community.mine.confirmedAt).toBeTruthy();
    expect(res.body.venue.community.lastConfirmedAt).toBeTruthy();
  });

  it("tallies crowd and floor votes, letting a client change or withdraw theirs", async () => {
    await request(app).post(`/api/venues/${id}/tags`).set("x-client-id", CLIENT).send({ kind: "crowd", value: "100–200" }).expect(200);
    await request(app).post(`/api/venues/${id}/tags`).set("x-client-id", OTHER).send({ kind: "crowd", value: "200+" }).expect(200);
    let res = await request(app).post(`/api/venues/${id}/tags`).set("x-client-id", CLIENT).send({ kind: "crowd", value: "200+" }).expect(200);
    expect(res.body.community.crowdVotes).toEqual({ "200+": 2 });
    expect(res.body.community.mine.crowdVote).toBe("200+");

    res = await request(app).post(`/api/venues/${id}/tags`).set("x-client-id", CLIENT).send({ kind: "crowd", value: "200+" }).expect(200);
    expect(res.body.community.crowdVotes).toEqual({ "200+": 1 });
    expect(res.body.community.mine.crowdVote).toBeNull();

    res = await request(app).post(`/api/venues/${id}/tags`).set("x-client-id", CLIENT).send({ kind: "floor", value: "Sprung Wood" }).expect(200);
    expect(res.body.community.floorVotes).toEqual({ "Sprung Wood": 1 });

    await request(app).post(`/api/venues/${id}/tags`).set("x-client-id", CLIENT).send({ kind: "floor", value: "Marble" }).expect(400);
    await request(app).post(`/api/venues/missing/tags`).set("x-client-id", CLIENT).send({ kind: "floor", value: "Hardwood" }).expect(404);
  });
});

describe("schedule change reports", () => {
  const id = "donns-depot-live-swing";

  it("stores reports newest-first and validates them", async () => {
    await request(app)
      .post(`/api/venues/${id}/reports`)
      .set("x-client-id", CLIENT)
      .send({ kind: "night_change", details: "Swing band moved to Wednesdays", effectiveDate: "2027-01-06" })
      .expect(201);
    const res = await request(app)
      .post(`/api/venues/${id}/reports`)
      .set("x-client-id", OTHER)
      .send({ kind: "missing_info", field: "coverCharge", details: "$12 on Saturdays now", reporterName: "Sam" })
      .expect(201);
    expect(res.body.community.reports.map((r: { kind: string }) => r.kind)).toEqual(["missing_info", "night_change"]);
    expect(res.body.community.reports[0]).toMatchObject({ field: "coverCharge", reporterName: "Sam" });

    await request(app).post(`/api/venues/${id}/reports`).set("x-client-id", CLIENT).send({ kind: "cancelled", details: "" }).expect(400);
    await request(app).post(`/api/venues/${id}/reports`).set("x-client-id", CLIENT).send({ kind: "nope", details: "hello there" }).expect(400);
    await request(app)
      .post(`/api/venues/${id}/reports`)
      .set("x-client-id", CLIENT)
      .send({ kind: "moved", details: "New spot", effectiveDate: "2027-02-30" })
      .expect(400);
  });
});

describe("POST /api/venues (Submit a Dance)", () => {
  it("creates a community venue using the city-center fallback", async () => {
    const res = await request(app).post("/api/venues").set("x-client-id", CLIENT).send(validSubmission).expect(201);
    const venue = res.body.venue as Venue;
    expect(venue.origin).toBe("community");
    expect(venue.id).toMatch(/^community-waco-swing-night-[0-9a-f]{6}$/);
    expect(venue).toMatchObject({
      metro: "Waco",
      lat: 31.5493,
      lng: -97.1467,
      locationApproximate: true,
      sourcePlatform: "community_submission",
      website: "https://example.org/waco-swing",
      crowdSizeLabel: null,
      floorType: null,
      youtubeVideos: [{ videoId: "j0okQaY8pyc", title: "Community-submitted clip", url: "https://www.youtube.com/watch?v=j0okQaY8pyc" }],
    });
    expect(venue.schedule).toEqual({
      frequency: "monthly",
      daysOfWeek: [5],
      weekOfMonth: [1, 3],
      lessonTime: "7:30 PM – 8:00 PM",
      socialTime: "8:00 PM – 11:00 PM",
      scheduleSummary: "1st & 3rd Friday of each month · Lesson 7:30 PM · Social 8:00 PM–11:00 PM",
    });

    expect(res.body.venue.moderationStatus).toBe("pending");

    reopen();
    const list = await request(app).get("/api/venues").expect(200);
    expect(list.body.venues).toHaveLength(SEED_VENUES.length);
    expect(list.body.venues.some((v: Venue) => v.id === venue.id)).toBe(false);
    await request(app).get(`/api/venues/${venue.id}`).expect(404);
  });

  it("uses explicit coordinates and the nearest metro", async () => {
    const res = await request(app)
      .post("/api/venues")
      .set("x-client-id", CLIENT)
      .send({ ...validSubmission, name: "Kyle Lindy Social", city: "Buda", lat: 30.0852, lng: -97.8403, frequency: "weekly", weekOfMonth: undefined })
      .expect(201);
    expect(res.body.venue).toMatchObject({ city: "Buda", metro: "Austin", locationApproximate: false, lat: 30.0852 });
  });

  it("rejects incomplete or out-of-state submissions with field errors", async () => {
    const missing = await request(app).post("/api/venues").set("x-client-id", CLIENT).send({ ...validSubmission, name: "", styles: [] }).expect(400);
    expect(Object.keys(missing.body.fields)).toEqual(expect.arrayContaining(["name", "styles"]));

    const unknownCity = await request(app).post("/api/venues").set("x-client-id", CLIENT).send({ ...validSubmission, city: "Nowhereville" }).expect(400);
    expect(unknownCity.body.fields.lat).toMatch(/latitude/);

    await request(app).post("/api/venues").set("x-client-id", CLIENT).send({ ...validSubmission, lat: 40.7, lng: -74 }).expect(400);
    await request(app).post("/api/venues").set("x-client-id", CLIENT).send({ ...validSubmission, youtubeUrl: "https://vimeo.com/1" }).expect(400);
    await request(app).post("/api/venues").set("x-client-id", CLIENT).send({ ...validSubmission, extra: true }).expect(400);
  });
});
