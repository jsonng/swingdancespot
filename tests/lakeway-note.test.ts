import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TEXAS_SEED_VENUES } from "../server/db";
import { clockFromInstant } from "../shared/schedule";
import type { Venue } from "../shared/types";
import type { CommunityActions } from "../src/components/Community";
import { VenueCard } from "../src/components/VenueCard";
import type { VenueResult } from "../src/lib/filters";
import { citySlug, groupDirectory, renderCityPageHtml } from "../worker/seo";

const note = "Big band social dance. Mostly ballroom and East Coast, all ages welcome.";
const seed = TEXAS_SEED_VENUES.find((v) => v.id === "lakeway-big-band-bash-republic-of-texas-big-band")!;
const venue: Venue = {
  ...seed,
  origin: "seed",
  submittedAt: null,
  community: { confirmCount: 0, lastConfirmedAt: null, crowdVotes: {}, floorVotes: {}, reports: [], mine: { confirmedAt: null, crowdVote: null, floorVote: null } },
};

function card(v: Venue): string {
  const result: VenueResult = {
    venue: v, occurrence: null, status: "confirmed",
    passes: true, inRegion: true, inArea: true, listed: true,
  };
  return renderToStaticMarkup(createElement(VenueCard, {
    result, now: clockFromInstant(new Date("2026-12-29T19:00:00Z")),
    selected: false, dateActive: false,
    onSelect: () => {}, onHover: () => {}, actions: {} as CommunityActions,
  }));
}

describe("Lakeway listing description", () => {
  it("shows the dance note on the city page and venue card, preserving the original description", () => {
    expect(seed.description?.startsWith(note)).toBe(true);
    expect(seed.description).toContain("Free monthly Big Band Bash at the Lakeway Activity Center");
    expect(seed.showDescriptionOnCard).toBe(true);
    const dir = groupDirectory([venue], []);
    const city = renderCityPageHtml(dir.cityMap.get(citySlug("Lakeway", "TX"))!, dir.stateMap.get("TX")!);
    expect(city).toContain(note);
    expect(card(venue)).toContain(note);
  });

  it("keeps descriptions off venue cards unless enabled", () => {
    const html = card({ ...venue, showDescriptionOnCard: undefined });
    expect(html).not.toContain('data-testid="card-description"');
    expect(html).not.toContain(note);
  });

  it("stores the same description in the seed database", () => {
    const db = new DatabaseSync(":memory:");
    try {
      const dir = path.resolve(__dirname, "../migrations");
      for (const file of fs.readdirSync(dir).filter((f) => f.endsWith(".sql")).sort()) {
        db.exec(fs.readFileSync(path.join(dir, file), "utf8"));
      }
      const rows = db.prepare("SELECT data FROM venues WHERE id = ?").all(seed.id) as { data: string }[];
      expect(rows).toHaveLength(1);
      expect(JSON.parse(rows[0].data)).toEqual(seed);
    } finally {
      db.close();
    }
  });
});
