import { describe, expect, it } from "vitest";
import { EMPTY_STATS_FILTERS, type StatsFilters } from "../shared/stats";
import { DEFAULT_FILTERS, type FilterState } from "../src/lib/filters";
import {
  initialMainFilters,
  initialStatsFilters,
  loadMainFilters,
  loadStatsFilters,
  MAIN_FILTERS_KEY,
  saveMainFilters,
  saveStatsFilters,
  STATS_FILTERS_KEY,
} from "../src/lib/filter-storage";

function memoryStorage(initial: Record<string, string> = {}) {
  const map = new Map(Object.entries(initial));
  return {
    map,
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => void map.set(k, v),
    removeItem: (k: string) => void map.delete(k),
  };
}

function throwingStorage() {
  const boom = () => {
    throw new Error("SecurityError: storage disabled");
  };
  return { getItem: boom, setItem: boom, removeItem: boom };
}

const chosen: FilterState = {
  ...DEFAULT_FILTERS,
  state: "CA",
  metro: "San Diego",
  metroState: null,
  styles: ["Lindy Hop", "Balboa"],
  music: ["live_band"],
  sizes: ["small"],
  beginner: true,
  college: true,
};

describe("main app filter persistence", () => {
  it("round-trips durable filters through save/load", () => {
    const store = memoryStorage();
    saveMainFilters(chosen, store);
    expect(store.map.has(MAIN_FILTERS_KEY)).toBe(true);
    expect(initialMainFilters("", store)).toEqual({ ...DEFAULT_FILTERS, ...{
      state: "CA",
      metro: "San Diego",
      styles: ["Lindy Hop", "Balboa"],
      music: ["live_band"],
      sizes: ["small"],
      beginner: true,
      college: true,
    } });
  });

  it("does not persist search text, dates, bounds, band filter or region-less transient state", () => {
    const store = memoryStorage();
    saveMainFilters(
      {
        ...chosen,
        query: "broken spoke",
        dateMode: "date",
        date: "2026-12-26",
        range: { from: "2026-12-24", to: "2026-12-27" },
        bounds: { south: 30, west: -98, north: 31, east: -97 },
        bandId: "some-band",
      },
      store,
    );
    const raw = JSON.parse(store.map.get(MAIN_FILTERS_KEY)!);
    expect(Object.keys(raw).sort()).toEqual(
      ["beginner", "college", "metro", "metroState", "music", "region", "sizes", "state", "styles"].sort(),
    );
    const restored = initialMainFilters("", store);
    expect(restored.query).toBe("");
    expect(restored.dateMode).toBe("any");
    expect(restored.date).toBeNull();
    expect(restored.range).toBeNull();
    expect(restored.bounds).toBeNull();
    expect(restored.bandId).toBeNull();
  });

  it("ignores transient fields even if an old stored blob contains them", () => {
    const store = memoryStorage({
      [MAIN_FILTERS_KEY]: JSON.stringify({ state: "TX", query: "old search", dateMode: "date", date: "2026-01-01" }),
    });
    const restored = initialMainFilters("", store);
    expect(restored.state).toBe("TX");
    expect(restored.query).toBe("");
    expect(restored.dateMode).toBe("any");
  });

  it("survives corrupt JSON and ignores invalid field values", () => {
    const corrupt = memoryStorage({ [MAIN_FILTERS_KEY]: "{not json" });
    expect(initialMainFilters("", corrupt)).toEqual(DEFAULT_FILTERS);

    const weird = memoryStorage({
      [MAIN_FILTERS_KEY]: JSON.stringify({
        state: "Texas!",
        metro: 42,
        styles: ["Lindy Hop", "Breakdance", 7, "Lindy Hop"],
        music: "live_band",
        sizes: ["huge", "medium"],
        beginner: "yes",
        college: 1,
        region: "mars",
      }),
    });
    expect(loadMainFilters(weird)).toEqual({
      styles: ["Lindy Hop"],
      music: [],
      sizes: ["medium"],
      beginner: false,
      college: false,
      region: "all",
      state: null,
      metro: null,
      metroState: null,
    });

    const arrayBlob = memoryStorage({ [MAIN_FILTERS_KEY]: "[1,2,3]" });
    expect(initialMainFilters("", arrayBlob)).toEqual(DEFAULT_FILTERS);
  });

  it("never throws when storage is unavailable (private mode / disabled)", () => {
    const store = throwingStorage();
    expect(() => saveMainFilters(chosen, store)).not.toThrow();
    expect(initialMainFilters("", store)).toEqual(DEFAULT_FILTERS);
    expect(() => saveStatsFilters({ ...EMPTY_STATS_FILTERS, college: true }, store)).not.toThrow();
    expect(initialStatsFilters("", store)).toEqual(EMPTY_STATS_FILTERS);
    expect(initialMainFilters("", null)).toEqual(DEFAULT_FILTERS);
  });

  it("lets URL filter params win over saved filters on initial load", () => {
    const store = memoryStorage();
    saveMainFilters(chosen, store); // saved: CA / San Diego + styles
    const linked = initialMainFilters("?state=TX&metro=Austin&view=list", store);
    expect(linked.state).toBe("TX");
    expect(linked.metro).toBe("Austin");
    // Saved preferences do not leak into a deep link.
    expect(linked.styles).toEqual([]);
    expect(linked.college).toBe(false);

    // Statewide link (?state=CA) clears a saved metro.
    const statewide = initialMainFilters("?state=ca&view=list", store);
    expect(statewide.state).toBe("CA");
    expect(statewide.metro).toBeNull();
  });

  it("does not treat non-filter URL params (e.g. ?view=list) as overriding saved filters", () => {
    const store = memoryStorage();
    saveMainFilters(chosen, store);
    expect(initialMainFilters("?view=list", store).metro).toBe("San Diego");
  });

  it("keeps filters cleared after Clear all / reload", () => {
    const store = memoryStorage();
    saveMainFilters(chosen, store);
    // Clear all resets to DEFAULT_FILTERS, which the save effect persists.
    saveMainFilters({ ...DEFAULT_FILTERS }, store);
    expect(store.map.has(MAIN_FILTERS_KEY)).toBe(false);
    expect(initialMainFilters("", store)).toEqual(DEFAULT_FILTERS);
  });
});

describe("/stats filter persistence", () => {
  const statsChosen: StatsFilters = {
    state: "UT",
    metro: "Salt Lake City",
    metroState: "UT",
    styles: ["West Coast Swing"],
    music: ["dj"],
    day: 4,
    college: true,
  };

  it("round-trips stats filters", () => {
    const store = memoryStorage();
    saveStatsFilters(statsChosen, store);
    expect(store.map.has(STATS_FILTERS_KEY)).toBe(true);
    expect(initialStatsFilters("", store)).toEqual(statsChosen);
    // Separate key from the main app.
    expect(store.map.has(MAIN_FILTERS_KEY)).toBe(false);
  });

  it("survives corrupt or invalid stored stats filters", () => {
    expect(initialStatsFilters("", memoryStorage({ [STATS_FILTERS_KEY]: "oops{" }))).toEqual(EMPTY_STATS_FILTERS);
    const invalid = memoryStorage({
      [STATS_FILTERS_KEY]: JSON.stringify({ state: 5, metro: "", styles: ["Nope"], music: ["radio"], day: 9, college: "y" }),
    });
    expect(loadStatsFilters(invalid)).toEqual(EMPTY_STATS_FILTERS);
  });

  it("lets URL filter params win over saved stats filters", () => {
    const store = memoryStorage();
    saveStatsFilters(statsChosen, store);
    expect(initialStatsFilters("?state=AZ", store)).toEqual({ ...EMPTY_STATS_FILTERS, state: "AZ" });
  });

  it("keeps stats filters cleared after Clear all / reload", () => {
    const store = memoryStorage();
    saveStatsFilters(statsChosen, store);
    saveStatsFilters(EMPTY_STATS_FILTERS, store);
    expect(store.map.has(STATS_FILTERS_KEY)).toBe(false);
    expect(initialStatsFilters("", store)).toEqual(EMPTY_STATS_FILTERS);
  });
});
