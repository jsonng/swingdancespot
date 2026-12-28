import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../server/app";
import { openDatabase } from "../server/db";
import { createStore } from "../server/store";
import { computeResults, DEFAULT_FILTERS, matchesQuery } from "../src/lib/filters";
import { centralNow } from "../shared/schedule";
import type { Band, Venue } from "../shared/types";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "swingspan-bands-"));
const dbFile = path.join(tmp, "bands.db");
let db = openDatabase(dbFile);
let app = createApp({ store: createStore(db) });

afterAll(() => {
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("swing bands API", () => {
  it("GET /api/bands returns the 240 verified bands, starting with Golden Hour Quartet", async () => {
    const res = await request(app).get("/api/bands");
    expect(res.status).toBe(200);
    const bands = res.body.bands as Band[];
    expect(bands).toHaveLength(240);
    expect(bands[0].id).toBe("golden-hour-quartet");
    expect(bands[0].gigs[0].venueId).toBe("radio-coffee-beer-south-austin");
    expect(new Set(bands.map((b) => b.metro))).toEqual(
      new Set(["Austin", "DFW", "Houston", "San Antonio", "New York City", "Los Angeles", "Chicago", "New Orleans", "SF Bay Area", "Seattle", "North Bay", "Sacramento", "San Diego", "San Luis Obispo", "Santa Barbara–Ventura", "Santa Cruz", "Amarillo", "El Paso", "Denver", "Boston", "Washington, DC", "Atlanta", "Portland", "Orange County", "Asheville", "Chattanooga", "Knoxville", "Nashville", "Orlando", "Raleigh-Durham", "Sarasota", "South Florida", "Tallahassee", "Tampa Bay", "Twin Cities", "Wilmington", "Phoenix", "Salt Lake City", "Las Vegas", "Reno", "Carson City", "Albuquerque", "Tucson", "Los Alamos", "Las Cruces", "Pittsburgh", "Philadelphia", "Reading", "Detroit", "Ann Arbor", "Columbus", "Cleveland", "Cincinnati", "Toledo", "St. Louis", "Kansas City", "Albany / Capital Region", "Hudson Valley", "Ithaca", "Rochester", "Metro East", "Peoria", "Champaign-Urbana", "Spokane", "Kitsap / Olympic Peninsula", "Bellingham", "Olympia", "Colorado Springs", "Fort Collins / Northern Colorado", "Grand Junction / Western Slope", "Hampton Roads", "Richmond", "Warrenton / Fauquier", "Baltimore", "Montgomery County", "Athens", "Savannah", "Eugene", "Rogue Valley", "Western Massachusetts", "Worcester / Central MA", "Lafayette / Acadiana", "Baton Rouge", "Oklahoma City", "Tulsa", "Lexington", "Louisville", "Charleston", "Florence", "Northern New Jersey", "South Jersey / Philadelphia", "Milwaukee", "Madison", "Racine / Kenosha", "Indianapolis", "Des Moines", "Connecticut", "Hartford", "Middletown", "New England", "Mobile", "Huntsville", "Omaha / Council Bluffs", "Coeur d'Alene / North Idaho", "Hot Springs", "Northwest Arkansas", "Greater Portland", "Greater Providence", "Morgantown"]),
    );
  });

  it("GET /api/bands supports q, metro and style filters", async () => {
    const q = await request(app).get("/api/bands").query({ q: "golden hour" });
    expect((q.body.bands as Band[]).map((b) => b.id)).toEqual(["golden-hour-quartet"]);
    const dfw = await request(app).get("/api/bands").query({ metro: "Dallas-Fort Worth" });
    expect((dfw.body.bands as Band[]).map((b) => b.id).sort()).toEqual(["buddys-big-band", "kat-hackett-and-la-pompe"]);
    const style = await request(app).get("/api/bands").query({ style: "Charleston" });
    expect((style.body.bands as Band[]).length).toBeGreaterThan(0);
    for (const b of style.body.bands as Band[]) expect(b.styles).toContain("Charleston");
  });

  it("GET /api/bands/:id returns one band or 404", async () => {
    const ok = await request(app).get("/api/bands/hot-club-of-cowtown");
    expect(ok.status).toBe(200);
    expect(ok.body.band.name).toBe("Hot Club of Cowtown");
    expect(ok.body.band.gigs).toHaveLength(2);
    const missing = await request(app).get("/api/bands/not-a-band");
    expect(missing.status).toBe(404);
  });

  it("GET /api/venues attaches linked bands, including Golden Hour Quartet on Radio South", async () => {
    const res = await request(app).get("/api/venues");
    expect(res.status).toBe(200);
    const venues = res.body.venues as Venue[];
    expect(venues).toHaveLength(710);
    const radio = venues.find((v) => v.id === "radio-coffee-beer-south-austin");
    expect(radio?.bands?.map((b) => b.id)).toEqual(["golden-hour-quartet"]);
    expect(radio?.bands?.[0].scheduleText).toBe("Every Sunday, 8:00–10:00 PM");
    const westgate = venues.find((v) => v.id === "central-market-westgate-austin");
    expect(westgate?.bands?.map((b) => b.id).sort()).toEqual(["debra-watson-and-the-smokin-aces", "hot-texas-swing-band"]);
    const gruene = venues.find((v) => v.id === "gruene-hall-new-braunfels");
    expect(gruene?.bands?.map((b) => b.id).sort()).toEqual(["hot-club-of-cowtown", "two-tons-of-steel"]);

    const one = await request(app).get("/api/venues/radio-coffee-beer-south-austin");
    expect(one.body.venue.bands[0].id).toBe("golden-hour-quartet");
  });

  it("re-opening the database keeps venues and does not duplicate bands or gigs", async () => {
    db.close();
    db = openDatabase(dbFile);
    app = createApp({ store: createStore(db) });
    const bands = (await request(app).get("/api/bands")).body.bands as Band[];
    expect(bands).toHaveLength(240);
    expect(bands.reduce((n, b) => n + b.gigs.length, 0)).toBe(357);
    expect((await request(app).get("/api/health")).body.venues).toBe(710);
  });
});

describe("unified search with band names", () => {
  async function venues(): Promise<Venue[]> {
    return (await request(app).get("/api/venues")).body.venues as Venue[];
  }

  it.each([
    ["Golden Hour Quartet", ["radio-coffee-beer-south-austin"]],
    ["Hot Texas Swing", ["central-market-westgate-austin"]],
    ["Hot Club of Cowtown", ["continental-club-wednesday-western-swing", "gruene-hall-new-braunfels"]],
  ])('searching "%s" returns the venues where that band plays', async (query, expected) => {
    const list = await venues();
    const hits = list.filter((v) => matchesQuery(v, query)).map((v) => v.id);
    for (const id of expected) expect(hits).toContain(id);
  });

  it('"Golden Hour Quartet" returns Radio Coffee & Beer (South)', async () => {
    const list = await venues();
    const results = computeResults(list, { ...DEFAULT_FILTERS, query: "Golden Hour Quartet" }, centralNow());
    expect(results.listed.map((r) => r.venue.id)).toContain("radio-coffee-beer-south-austin");
  });

  it("band filter limits venues to those where the band plays", async () => {
    const list = await venues();
    const results = computeResults(list, { ...DEFAULT_FILTERS, bandId: "hot-club-of-cowtown" }, centralNow());
    expect(results.listed.map((r) => r.venue.id).sort()).toEqual([
      "continental-club-wednesday-western-swing",
      "gruene-hall-new-braunfels",
    ]);
  });
});
