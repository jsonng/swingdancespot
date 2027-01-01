import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { SEED_SPECIAL_EVENTS } from "../server/db";
import type { SpecialEvent } from "../shared/types";
import { eventBadgeLabel } from "../src/components/SpecialEventsList";
import { eventFloorLabel } from "../src/lib/venue-list-events";
import { renderEventDetailHtml, renderEventsPageHtml } from "../worker/seo";

const dataDir = path.resolve(__dirname, "../server/data");
const imported = {
  "special-events-austin-elephant-room-2027.json": 4,
  "special-events-slo-slox-2027.json": 1,
  "special-events-florida-festivals-2027.json": 15,
  "special-events-chicago-festivals-2027.json": 3,
  "special-events-houston-lindyfest-2027.json": 1,
  "special-events-san-antonio-lamplighters-2027.json": 1,
};
const readEvents = (file: string): SpecialEvent[] =>
  (JSON.parse(fs.readFileSync(path.join(dataDir, file), "utf8")) as { events: SpecialEvent[] }).events;
const events = Object.keys(imported).flatMap(readEvents);

function eventLd(html: string): Record<string, any> { // eslint-disable-line
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) {
    const value = JSON.parse(m[1]);
    if (value["@type"] === "DanceEvent" || value["@type"] === "MusicEvent") return value;
  }
  throw new Error("Event structured data missing");
}

describe("December 2026 import of 2027 special events", () => {
  it("loads every imported event exactly once", () => {
    for (const [file, count] of Object.entries(imported)) expect(readEvents(file)).toHaveLength(count);
    for (const e of events) {
      expect(SEED_SPECIAL_EVENTS.filter((s) => s.id === e.id)).toEqual([e]);
    }
    expect(new Set(SEED_SPECIAL_EVENTS.map((e) => e.id)).size).toBe(SEED_SPECIAL_EVENTS.length);
  });

  it("keeps the Boca event consistent with its linked venue", () => {
    const matches = SEED_SPECIAL_EVENTS.filter(
      (e) => e.id === "swing-dance-party-boca-fred-astaire-live-fness-2027-01-09",
    );
    expect(matches).toHaveLength(1);
    expect(matches[0].metro).toBe("South Florida");
    expect(matches[0].city).toBe("Boca Raton");
  });

  it("emits structured data for all imported events", () => {
    for (const e of events) {
      const ld = eventLd(renderEventDetailHtml(e, { past: false, venue: null }));
      expect(ld.image).toEqual(["https://swingdancespot.com/icon-512.png"]);
      expect(ld.startDate.slice(0, 10)).toBe(e.date);
      const overnight = !e.endDate && e.endTime === "12:00 AM";
      if (overnight) expect(ld.endDate > ld.startDate).toBe(true);
      else expect(ld.endDate.slice(0, 10)).toBe(e.endDate || e.date);
      expect(ld.offers.url).toMatch(/^https:\/\//);
      expect(Boolean(ld.performer)).toBe(Boolean(e.liveBand));
    }
    const chicago = events.find((e) => e.id === "festival-2027-swing-city-chicago-schaumburg")!;
    expect(eventLd(renderEventDetailHtml(chicago, { past: false, venue: null })).offers.price).toBeUndefined();
  });

  it("labels concert-only events as concerts rather than dances", () => {
    const concerts = events.filter((e) => e.tags.includes("concert-only"));
    expect(concerts).toHaveLength(6);
    for (const e of concerts) {
      const html = renderEventDetailHtml(e, { past: false, venue: null });
      expect(html).toContain("★ Concert only");
      expect(html).not.toContain("★ Special Social");
      expect(eventLd(html)["@type"]).toBe("MusicEvent");
      expect(eventBadgeLabel(e)).toMatch(/^Concert only · /);
      expect(eventFloorLabel(e)).toBe("Concert only");
    }
    const first = concerts.find((e) => e.id === "elephant-room-2027-01-03-bree-romeo-quartet-austin")!;
    expect(renderEventsPageHtml([first])).toContain("Concert 8:00 PM–12:00 AM");
    expect(renderEventsPageHtml([first])).not.toContain("Dance 8:00 PM");
    const dance = events.find((e) => e.id === "adw-2027-01-16-troy-anderson-hot-five-miami-beach")!;
    expect(renderEventsPageHtml([dance])).toContain("Dance 4:00 PM–6:00 PM");
    expect(eventLd(renderEventDetailHtml(dance, { past: false, venue: null }))["@type"]).toBe("DanceEvent");
  });

  it("shows opening and closing times of a multi-day event separately when the closing clock time is earlier", () => {
    const e = events.find((x) => x.id === "festival-2027-mblx-miami-beach-lindy-xchange")!;
    const html = renderEventDetailHtml(e, { past: false, venue: null });
    expect(html).toContain("Starts 2:00 PM · Ends 12:00 PM on Jan 18");
    expect(html).not.toContain("Dance 2:00 PM–12:00 PM");
  });
});
