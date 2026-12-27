import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../server/app";
import { openDatabase } from "../server/db";
import { defaultGeocoder, type Geocoder } from "../server/geocode";
import { createStore } from "../server/store";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "swingmap-geocode-"));
const CLIENT = "geocode-client-01";
const PASS = "geo-pass";
let n = 0;

const submission = {
  name: "Geocode Test Swing",
  organizer: "Geo Swing Club",
  city: "Waco",
  address: "700 Austin Ave, Waco, TX 76701",
  venueType: "hall",
  sizeTier: "small",
  frequency: "weekly",
  daysOfWeek: [4],
  socialStart: "20:00",
  styles: ["Lindy Hop"],
  musicType: "dj",
  beginnerLesson: true,
};

function makeApp(geocoder: Geocoder | null) {
  const db = openDatabase(path.join(tmp, `g${n++}.db`));
  return { db, app: createApp({ store: createStore(db), adminPasscode: PASS, requireAdminPasscode: true, geocoder }) };
}

async function pendingRecord(app: ReturnType<typeof createApp>, id: string) {
  const res = await request(app).get("/api/admin/submissions?status=all").set("X-Admin-Passcode", PASS).expect(200);
  return res.body.submissions.find((s: { id: string }) => s.id === id);
}

afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

describe("address auto-geocoding", () => {
  it("is disabled under tests by default", () => {
    expect(defaultGeocoder()).toBeNull();
  });

  it("stores Nominatim coordinates with locationApproximate false", async () => {
    const calls: string[] = [];
    const { db, app } = makeApp(async (address, city) => {
      calls.push(`${address}|${city}`);
      return { lat: 31.5582, lng: -97.1297 };
    });
    const res = await request(app).post("/api/venues").set("x-client-id", CLIENT).send(submission).expect(201);
    expect(calls).toEqual(["700 Austin Ave, Waco, TX 76701|Waco"]);
    expect(res.body.venue).toMatchObject({ lat: 31.5582, lng: -97.1297, locationApproximate: false, moderationStatus: "pending" });
    db.close();
  });

  it("falls back to the city center when geocoding fails or throws", async () => {
    for (const geocoder of [async () => null, async () => { throw new Error("timeout"); }] as Geocoder[]) {
      const { db, app } = makeApp(geocoder);
      const res = await request(app).post("/api/venues").set("x-client-id", CLIENT).send(submission).expect(201);
      expect(res.body.venue).toMatchObject({ lat: 31.5493, lng: -97.1467, locationApproximate: true });
      expect(await pendingRecord(app, res.body.venue.id)).toBeTruthy();
      db.close();
    }
  });

  it("falls back to Oklahoma city centers for Oklahoma submissions", async () => {
    const { db, app } = makeApp(async () => null);
    const res = await request(app)
      .post("/api/venues")
      .set("x-client-id", CLIENT)
      .send({
        ...submission,
        name: "Tulsa Swing Social",
        city: "Tulsa",
        state: "OK",
        address: "1123 E 35th Pl, Tulsa, OK 74105",
      })
      .expect(201);
    expect(res.body.venue).toMatchObject({
      city: "Tulsa",
      metro: "Tulsa",
      state: "OK",
      lat: 36.154,
      lng: -95.9928,
      locationApproximate: true,
    });
    db.close();
  });

  it("does not geocode when explicit coordinates are supplied", async () => {
    let called = false;
    const { db, app } = makeApp(async () => {
      called = true;
      return { lat: 1, lng: 1 };
    });
    const res = await request(app)
      .post("/api/venues")
      .set("x-client-id", CLIENT)
      .send({ ...submission, lat: 30.0852, lng: -97.8403, city: "Buda" })
      .expect(201);
    expect(called).toBe(false);
    expect(res.body.venue).toMatchObject({ lat: 30.0852, lng: -97.8403 });
    db.close();
  });
});
