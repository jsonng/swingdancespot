import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../server/app";
import { openDatabase } from "../server/db";
import { createStore } from "../server/store";
import { filterSpecialEvents } from "../src/components/SpecialEventsList";
import { DEFAULT_FILTERS } from "../src/lib/filters";
import { eventFloorLabel, splitVenueListSpecialEvents } from "../src/lib/venue-list-events";
import type { SpecialEvent, Venue } from "../shared/types";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "swingmap-venue-list-events-"));
afterAll(() => fs.rmSync(tmp, { recursive: true, force: true }));

async function loadData(): Promise<{ events: SpecialEvent[]; venues: Venue[] }> {
  const db = openDatabase(path.join(tmp, "d.db"));
  const app = createApp({ store: createStore(db) });
  const events = (await request(app).get("/api/events").expect(200)).body.events as SpecialEvent[];
  const venues = (await request(app).get("/api/venues").expect(200)).body.venues as Venue[];
  db.close();
  return { events, venues };
}

describe("Special Events default-on in the Venues list", () => {
  it("shows each matching event exactly once: linked events on listed venue cards, others as cards", async () => {
    const { events, venues } = await loadData();
    const matching = filterSpecialEvents(events, DEFAULT_FILTERS, "all", null);
    const { badgesByVenue, cards } = splitVenueListSpecialEvents(matching, venues.map((v) => v.id));
    const badged = [...badgesByVenue.values()].flat();
    expect(badged.length + cards.length).toBe(matching.length);
    const ids = new Set([...badged, ...cards].map((e) => e.id));
    expect(ids.size).toBe(matching.length);
    for (const e of badged) expect(e.venueId && venues.some((v) => v.id === e.venueId)).toBeTruthy();
    for (const e of cards) expect(!e.venueId || !venues.some((v) => v.id === e.venueId)).toBe(true);
    // Sorted soonest first.
    for (let i = 1; i < cards.length; i++) expect(cards[i - 1].date <= cards[i].date).toBe(true);
  });

  it("Fredericksburg filter surfaces the standalone Glenn Miller stop as a Special Event card", async () => {
    const { events, venues } = await loadData();
    const filters = { ...DEFAULT_FILTERS, state: "TX", metro: "Fredericksburg" };
    const matching = filterSpecialEvents(events, filters, "all", null);
    expect(matching.map((e) => e.id)).toContain("gmo-2027-fredericksburg-umc-fredericksburg");
    const localVenues = venues.filter((v) => v.metro === "Fredericksburg");
    const { cards } = splitVenueListSpecialEvents(matching, localVenues.map((v) => v.id));
    const gmo = cards.find((e) => e.id === "gmo-2027-fredericksburg-umc-fredericksburg");
    expect(gmo).toBeTruthy();
    expect(eventFloorLabel(gmo!)).toBe("Concert only");
  });

  it("a linked event whose venue card is hidden by filters falls back to its own card", () => {
    const ev = { id: "x", venueId: "v1", date: "2027-01-01", title: "X", tags: ["dance-floor"] } as unknown as SpecialEvent;
    expect(splitVenueListSpecialEvents([ev], ["v1"]).badgesByVenue.get("v1")).toHaveLength(1);
    expect(splitVenueListSpecialEvents([ev], ["v1"]).cards).toHaveLength(0);
    expect(splitVenueListSpecialEvents([ev], []).cards.map((e) => e.id)).toEqual(["x"]);
    expect(eventFloorLabel(ev)).toBe("Dance floor");
    expect(eventFloorLabel({ tags: [] })).toBeNull();
  });

  it("App wires matching Special Events onto the map and Venues list by default", () => {
    const app = fs.readFileSync(path.join(__dirname, "../src/App.tsx"), "utf8");
    expect(app).toContain('specialEvents={view === "bands" ? NO_SPECIAL_EVENTS : mapSpecialEvents}');
    expect(app).toContain('eventsMode={view === "events"}');
    expect(app).toContain("specialEventCards={venueListEvents.cards}");
    expect(app).not.toContain('specialEvents={view === "events" ? mapSpecialEvents : NO_SPECIAL_EVENTS}');
  });
});
