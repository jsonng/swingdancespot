import { describe, expect, it } from "vitest";
import { SEED_VENUES } from "../server/db";
import type { Venue } from "../shared/types";
import { computeResults, DEFAULT_FILTERS } from "../src/lib/filters";
import { centralNow } from "../shared/schedule";

const venues = SEED_VENUES.map(
  (v) => ({ ...v, origin: "seed", submittedAt: null, community: {} }) as unknown as Venue,
);
const now = centralNow(new Date("2026-12-20T18:00:00Z"));

/** Mirrors the map's visible-marker rule in MapView. */
const mapVisible = (results: ReturnType<typeof computeResults>) => results.all.filter((r) => r.passes && r.inRegion);

describe("region filters", () => {
  it("College Scenes restricts both the list and the map to the twenty-six college clubs", () => {
    const results = computeResults(venues, { ...DEFAULT_FILTERS, region: "college" }, now);
    const college = [
      "aggie-country-dance-club-vfw-bryan",
      "aggiewesties-college-station",
      "arizona-swing-cats-jittercat-jive-tucson",
      "arizona-swing-cats-monday-tucson",
      "ausda-friday-swing-jan-dempsey-auburn",
      "bubble-city-swing-thursday-urbana",
      "cal-poly-swing-club-sunday-lessons",
      "cardinal-west-coast-swing-stanford-thursday",
      "cyclone-swing-society-memorial-union-ames",
      "davis-swing-dancers-monday-uc-davis",
      "iu-swing-dance-club-imu-bloomington",
      "lindy-on-sproul-uc-berkeley",
      "michigan-tech-swing-club-houghton",
      "osu-swing-club-friday-social-corvallis",
      "penn-state-swing-monday-state-college",
      "penn-state-swing-wednesday-the-press",
      "purdue-night-train-west-lafayette",
      "rexburg-byui-wednesday-country-dancing-manwaring-center",
      "stanford-swing-dancers-tuesday-stanford",
      "swing-ann-arbor-wednesday-night-swing",
      "swing-dance-at-uci-tuesday-lessons",
      "texas-tech-country-swing-lubbock",
      "ua-swing-kids-monday-adohi-hall-fayetteville",
      "university-city-swing-philadelphia-wednesday",
      "utd-stop-pretending-you-cant-dance",
      "utsa-swing-dance-society-thursday",
    ];
    expect(results.listed.map((r) => r.venue.id).sort()).toEqual(college);
    expect(mapVisible(results).map((r) => r.venue.id).sort()).toEqual(college);
  });

  it("Lindy Hop + East Coast Swing excludes Texas Tech Country Swing", () => {
    const results = computeResults(
      venues,
      { ...DEFAULT_FILTERS, styles: ["Lindy Hop", "East Coast Swing"] },
      now,
    );
    expect(results.listed.map((r) => r.venue.id)).not.toContain("texas-tech-country-swing-lubbock");
    const country = computeResults(venues, { ...DEFAULT_FILTERS, styles: ["Country Swing"] }, now);
    const countryIds = country.listed.map((r) => r.venue.id);
    expect(countryIds).toContain("texas-tech-country-swing-lubbock");
    expect(countryIds).toHaveLength(100); // Texas Tech + 19 dance halls + GA Country Swing (Wave 4) + 8 Wave 5 + 24 Wave 6 + 4 Wave 7 + 9 Wave 8 + 4 Wave 9 + 2 Oklahoma + 2 Rhode Island
  });
});
