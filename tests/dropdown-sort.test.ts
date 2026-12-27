import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { compareAlpha, regionsFromVenues, statesAlphabetical } from "../src/lib/regions";
import { cityGroups, CROSS_STATE } from "../src/components/CitySelect";
import type { RegionsResponse, VenueRecord } from "../shared/types";

const regions: RegionsResponse = {
  totalVenues: 20,
  states: [
    {
      code: "TX",
      name: "Texas",
      count: 9,
      metros: [
        { name: "Houston", count: 4 },
        { name: "Dallas-Fort Worth", count: 3 },
        { name: "austin", count: 2 },
      ],
    },
    {
      code: "CA",
      name: "California",
      count: 6,
      metros: [
        { name: "Los Angeles", count: 4 },
        { name: "SF Bay Area", count: 2 },
      ],
    },
    {
      code: "DC",
      name: "District of Columbia",
      count: 3,
      metros: [{ name: "Washington, DC", count: 2 }],
    },
    {
      code: "VA",
      name: "Virginia",
      count: 2,
      metros: [{ name: "Washington, DC", count: 1 }, { name: "Richmond", count: 1 }],
    },
  ],
};

const sorted = (names: string[]) => [...names].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));

describe("alphabetical State and Metro dropdowns", () => {
  it("sorts states alphabetically by full state name without mutating the input", () => {
    const before = regions.states.map((s) => s.code);
    const names = statesAlphabetical(regions.states).map((s) => s.name);
    expect(names).toEqual(["California", "District of Columbia", "Texas", "Virginia"]);
    expect(regions.states.map((s) => s.code)).toEqual(before);
  });

  it("compares names case-insensitively", () => {
    expect(["beta", "Alpha", "charlie"].sort(compareAlpha)).toEqual(["Alpha", "beta", "charlie"]);
  });

  it("sorts metros alphabetically within a selected state (by displayed name)", () => {
    const groups = cityGroups(regions, "TX");
    expect(groups).toHaveLength(1);
    // Dallas-Fort Worth is shown as "DFW", so it sorts under D, before Houston.
    expect(groups[0].cities.map((c) => c.name)).toEqual(["austin", "Dallas-Fort Worth", "Houston"]);
  });

  it("groups nationwide metros under states listed alphabetically, each group alphabetical", () => {
    const groups = cityGroups(regions, null);
    expect(groups.map((g) => g.name)).toEqual(["California", "District of Columbia", "Texas", "Virginia"]);
    for (const g of groups) {
      const names = g.cities.map((c) => c.name);
      expect(names).toEqual(sorted(names));
    }
    const dc = groups.find((g) => g.code === "DC")!;
    expect(dc.cities.find((c) => c.name === "Washington, DC")?.state).toBe(CROSS_STATE);
  });

  it("keeps the /api/regions client fallback ordered by venue count", () => {
    const v = (state: string, metro: string) => ({ state, metro }) as unknown as VenueRecord;
    const r = regionsFromVenues([v("AZ", "Phoenix"), v("TX", "Austin"), v("TX", "Houston"), v("CA", "Los Angeles"), v("CA", "San Diego"), v("CA", "Fresno")]);
    expect(r.states.map((s) => s.code)).toEqual(["CA", "TX", "AZ"]);
  });

  it("uses alphabetical state order in every State picker and leaves /stats rankings alone", () => {
    for (const file of ["FilterBar.tsx", "MobileFilterSheet.tsx", "MobileQuickStrip.tsx"]) {
      const src = readFileSync(new URL(`../src/components/${file}`, import.meta.url), "utf8");
      expect(src).toContain("statesAlphabetical(");
      expect(src).not.toMatch(/\{(p\.)?regions\.states\.map\(/);
    }
    const stats = readFileSync(new URL("../src/components/StatsPage.tsx", import.meta.url), "utf8");
    expect(stats.match(/statesAlphabetical\(regions\.states\)/g)).toHaveLength(3);
    expect(stats).not.toMatch(/\{regions\.states\.map\(/);
    // Ranking order on /stats is unchanged.
    expect(stats).toContain("sorted.sort((a, b) => a.rank - b.rank)");
  });
});
