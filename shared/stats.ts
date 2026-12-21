/**
 * SwingDanceSpot scene rankings: the transparent 100-point "Scene Vitality Score".
 * Pure functions over approved venues + verified bands (shared by the API and the /stats page).
 */
import { stateName } from "./states";
import type { Band, MusicType, VenueRecord } from "./types";
import { isCollegeClub } from "./venue-utils";

/** States with completed statewide research (everything else is "major metro only"). Extend as research finishes. */
export const STATEWIDE_STATES = new Set(["CA", "TX", "FL", "NC", "MN", "TN", "AZ", "UT", "NV", "NM", "PA", "MI", "OH", "MO", "NY", "IL", "WA", "CO", "VA", "MD", "GA", "OR", "MA", "LA", "DC", "OK"]);

/** Minimum verified venues for a metro to appear on the main leaderboard. */
export const MIN_RANKED_VENUES = 3;

export const CORE_STYLES = ["Lindy Hop", "East Coast Swing", "West Coast Swing", "Balboa", "Blues", "Country Swing"] as const;

export const PILLAR_MAX = { rhythm: 25, liveMusic: 20, days: 15, styles: 15, scale: 15, beginner: 10 } as const;

export type Coverage = "statewide" | "major_metro";
export type SceneKind = "metro" | "state";

export interface PillarScores {
  /** Weekly Rhythm & Volume (25). */
  rhythm: number;
  /** Live Music & Bands (20) = venueShare + bands. */
  liveMusic: number;
  liveMusicVenueShare: number;
  liveMusicBands: number;
  /** Days-of-Week Coverage (15). */
  days: number;
  /** Style Diversity (15). */
  styles: number;
  /** Scale & Venue Footprint (15). */
  scale: number;
  /** Beginner-Friendliness (10). */
  beginner: number;
}

export interface SceneStats {
  kind: SceneKind;
  /** Stable key (normalized metro name or state code). */
  key: string;
  name: string;
  /** State codes the scene spans (metros can span several, e.g. Washington, DC across DC/MD/VA). */
  states: string[];
  /** Display label for the state(s), e.g. "CA" or "DC / MD / VA". */
  stateLabel: string;
  /** Filter target for "Browse venues": state code when the scene sits in one state, null for cross-state metros. */
  filterState: string | null;
  /** Venue metro name to filter by (metros only). */
  filterMetro: string | null;
  coverage?: Coverage;
  venueCount: number;
  bandCount: number;
  monthlyNights: number;
  daysCovered: number;
  liveShare: number;
  weeklyShare: number;
  /** Integer count of venues with schedule.frequency === "weekly". */
  weeklyVenueCount: number;
  /** Sun–Sat counts of venues dancing on each night of the week in this scene. */
  nightsOfWeek: NightCount[];
  /** Venues by music type in this scene. */
  musicSplit: MusicSplit;
  /** Top dance styles (by venue count) in this scene. */
  topStyles: StyleCount[];
  beginnerShare: number;
  coreStyles: string[];
  weightedVenues: number;
  pillars: PillarScores;
  score: number;
  /** Small-scene quality (0–100), only meaningful for metros with 3–8 venues. */
  smallSceneScore: number;
  rank: number;
}

export interface NightCount {
  day: number;
  label: string;
  count: number;
}
export interface MusicSplit {
  live_band: number;
  both: number;
  dj: number;
}
export interface StyleCount {
  style: string;
  venues: number;
}

export interface NationwideSummary {
  venues: number;
  bands: number;
  states: number;
  metros: number;
  monthlyNights: number;
  nightsOfWeek: { day: number; label: string; venues: number }[];
  busiestNight: { day: number; label: string; venues: number } | null;
  styles: StyleCount[];
  musicSplit: MusicSplit;
  beginnerVenues: number;
}

export interface StatsResponse {
  generatedAt: string;
  summary: NationwideSummary;
  metros: SceneStats[];
  emergingMetros: SceneStats[];
  states: SceneStats[];
}

export const DAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const round1 = (n: number) => Math.round(n * 10) / 10;

/** Normalizes metro names so band records join the same scene as venues (e.g. "DFW" → "Dallas-Fort Worth"). */
export function normalizeMetro(metro: string | null | undefined, city?: string | null): string {
  const raw = (metro || city || "Unknown").trim();
  const v = raw.toLowerCase().replace(/[’']/g, "").replace(/\s+/g, " ");
  if (/^(dfw|dallas|fort worth|dallas[- \/]fort worth|dallas-ft\.? worth)$/.test(v)) return "Dallas-Fort Worth";
  if (/^(washington,? ?d\.?c\.?|dc|washington metro|dmv)$/.test(v)) return "Washington, DC";
  if (/^(nyc|new york|new york city)$/.test(v)) return "New York City";
  if (/^(sf bay area|san francisco bay area|bay area|san francisco)$/.test(v)) return "SF Bay Area";
  if (/^(la|los angeles)$/.test(v)) return "Los Angeles";
  if (/^(orange county|oc)$/.test(v)) return "Orange County";
  return raw;
}

const metroKey = (name: string) => name.toLowerCase();

export function venueMonthlyNights(v: Pick<VenueRecord, "schedule">): number {
  const s = v.schedule;
  if (s.frequency === "weekly") return 4.33 * Math.max(1, s.daysOfWeek?.length || 1);
  if (s.frequency === "monthly") return Math.max(1, s.weekOfMonth?.length || 1);
  return 0.5;
}

export function liveMusicWeight(musicType: string): number {
  if (musicType === "live_band") return 1;
  if (musicType === "both") return 0.6;
  return 0;
}

const sizeWeight = (tier: string) => (tier === "large" ? 3 : tier === "medium" ? 2 : 1);

function logScale(value: number, cap: number, points: number): number {
  return points * Math.min(1, Math.log(1 + Math.max(0, value)) / Math.log(1 + cap));
}

const CAPS = {
  metro: { nights: 60, bands: 10, scale: 35 },
  state: { nights: 160, bands: 25, scale: 90 },
};

type VenueLike = Pick<VenueRecord, "id" | "state" | "metro" | "city" | "styles" | "musicType" | "sizeTier" | "schedule" | "beginnerLesson">;
type BandLike = Pick<Band, "id" | "state" | "metro" | "city">;

function coreStylesOf(venues: VenueLike[]): string[] {
  const found = new Set<string>();
  for (const v of venues) {
    for (const s of v.styles ?? []) {
      const hit = CORE_STYLES.find((c) => c.toLowerCase() === s.trim().toLowerCase());
      if (hit) found.add(hit);
    }
  }
  return CORE_STYLES.filter((c) => found.has(c));
}

export function sceneNightsOfWeek(venues: Pick<VenueRecord, "schedule">[]): NightCount[] {
  return DAY_LABELS.map((label, day) => ({
    day,
    label,
    count: venues.filter((v) => (v.schedule.daysOfWeek ?? []).includes(day)).length,
  }));
}

export function sceneMusicSplit(venues: Pick<VenueRecord, "musicType">[]): MusicSplit {
  const split: MusicSplit = { live_band: 0, both: 0, dj: 0 };
  for (const v of venues) {
    if (v.musicType === "live_band") split.live_band += 1;
    else if (v.musicType === "both") split.both += 1;
    else split.dj += 1;
  }
  return split;
}

export function sceneTopStyles(venues: Pick<VenueRecord, "styles">[], limit = 6): StyleCount[] {
  const counts = new Map<string, number>();
  for (const v of venues) {
    const seen = new Set<string>();
    for (const raw of v.styles ?? []) {
      const t = raw.trim();
      if (!t) continue;
      const style = CORE_STYLES.find((c) => c.toLowerCase() === t.toLowerCase()) ?? t;
      if (seen.has(style.toLowerCase())) continue;
      seen.add(style.toLowerCase());
      counts.set(style, (counts.get(style) ?? 0) + 1);
    }
  }
  return [...counts]
    .map(([style, count]) => ({ style, venues: count }))
    .sort((a, b) => b.venues - a.venues || a.style.localeCompare(b.style))
    .slice(0, limit);
}

function computeScene(
  kind: SceneKind,
  key: string,
  name: string,
  venues: VenueLike[],
  bandCount: number,
  states: string[],
): Omit<SceneStats, "rank"> {
  const caps = CAPS[kind];
  const venueCount = venues.length;
  const monthlyNights = venues.reduce((sum, v) => sum + venueMonthlyNights(v), 0);

  let dayScore = 0;
  let daysCovered = 0;
  for (let d = 0; d < 7; d++) {
    const weekly = venues.some((v) => v.schedule.frequency === "weekly" && (v.schedule.daysOfWeek ?? []).includes(d));
    const monthly = venues.some((v) => v.schedule.frequency === "monthly" && (v.schedule.daysOfWeek ?? []).includes(d));
    if (weekly) {
      dayScore += 1;
      daysCovered += 1;
    } else if (monthly) {
      dayScore += 0.5;
      daysCovered += 1;
    }
  }

  const liveShare = venueCount ? venues.reduce((s, v) => s + liveMusicWeight(v.musicType), 0) / venueCount : 0;
  const weeklyShare = venueCount ? venues.filter((v) => v.schedule.frequency === "weekly").length / venueCount : 0;
  const beginnerShare = venueCount ? venues.filter((v) => v.beginnerLesson).length / venueCount : 0;
  const coreStyles = coreStylesOf(venues);
  const styleBreadth = coreStyles.length / CORE_STYLES.length;
  const weightedVenues = venues.reduce((s, v) => s + sizeWeight(v.sizeTier), 0);

  const liveMusicVenueShare = liveShare * 10;
  const liveMusicBands = logScale(bandCount, caps.bands, 10);
  const pillars: PillarScores = {
    rhythm: logScale(monthlyNights, caps.nights, PILLAR_MAX.rhythm),
    liveMusic: liveMusicVenueShare + liveMusicBands,
    liveMusicVenueShare,
    liveMusicBands,
    days: (dayScore / 7) * PILLAR_MAX.days,
    styles: PILLAR_MAX.styles * styleBreadth,
    scale: logScale(weightedVenues, caps.scale, PILLAR_MAX.scale),
    beginner: beginnerShare * PILLAR_MAX.beginner,
  };
  const score = pillars.rhythm + pillars.liveMusic + pillars.days + pillars.styles + pillars.scale + pillars.beginner;
  const smallSceneScore = ((weeklyShare + liveShare + styleBreadth + beginnerShare) / 4) * 100;

  const distinctStates = [...new Set(states)];
  return {
    kind,
    key,
    name,
    states: distinctStates,
    stateLabel: distinctStates.join(" / "),
    filterState: kind === "state" ? key : distinctStates.length === 1 ? distinctStates[0] : null,
    filterMetro: kind === "metro" ? name : null,
    ...(kind === "state" ? { coverage: (STATEWIDE_STATES.has(key) ? "statewide" : "major_metro") as Coverage } : {}),
    venueCount,
    bandCount,
    monthlyNights: round1(monthlyNights),
    daysCovered,
    liveShare: Math.round(liveShare * 1000) / 1000,
    weeklyShare: Math.round(weeklyShare * 1000) / 1000,
    weeklyVenueCount: venues.filter((v) => v.schedule.frequency === "weekly").length,
    nightsOfWeek: sceneNightsOfWeek(venues),
    musicSplit: sceneMusicSplit(venues),
    topStyles: sceneTopStyles(venues),
    beginnerShare: Math.round(beginnerShare * 1000) / 1000,
    coreStyles,
    weightedVenues,
    pillars: Object.fromEntries(Object.entries(pillars).map(([k, v]) => [k, round1(v)])) as unknown as PillarScores,
    score: round1(score),
    smallSceneScore: round1(smallSceneScore),
  };
}

function rankByScore<T extends { score: number; venueCount: number; name: string }>(list: T[]): (T & { rank: number })[] {
  return [...list]
    .sort((a, b) => b.score - a.score || b.venueCount - a.venueCount || a.name.localeCompare(b.name))
    .map((s, i) => ({ ...s, rank: i + 1 }));
}

const stateOf = (x: { state?: string | null }) => (x.state || "TX").toUpperCase();

export function computeStats(venues: VenueLike[], bands: BandLike[]): StatsResponse {
  // ---- Metros -----------------------------------------------------------------
  const metroVenues = new Map<string, { name: string; venues: VenueLike[]; states: string[] }>();
  for (const v of venues) {
    const name = normalizeMetro(v.metro, v.city);
    const k = metroKey(name);
    const entry = metroVenues.get(k) ?? { name, venues: [], states: [] };
    entry.venues.push(v);
    entry.states.push(stateOf(v));
    metroVenues.set(k, entry);
  }
  const metroBands = new Map<string, number>();
  for (const b of bands) {
    const k = metroKey(normalizeMetro(b.metro, b.city));
    metroBands.set(k, (metroBands.get(k) ?? 0) + 1);
  }
  const allMetros = [...metroVenues.entries()].map(([k, e]) =>
    computeScene("metro", k, e.name, e.venues, metroBands.get(k) ?? 0, e.states),
  );
  const metros = rankByScore(allMetros.filter((m) => m.venueCount >= MIN_RANKED_VENUES));
  const emergingMetros = allMetros
    .filter((m) => m.venueCount < MIN_RANKED_VENUES)
    .sort((a, b) => b.venueCount - a.venueCount || b.score - a.score || a.name.localeCompare(b.name))
    .map((m, i) => ({ ...m, rank: i + 1 }));

  // ---- States -----------------------------------------------------------------
  const stateVenues = new Map<string, VenueLike[]>();
  for (const v of venues) {
    const code = stateOf(v);
    stateVenues.set(code, [...(stateVenues.get(code) ?? []), v]);
  }
  const stateBands = new Map<string, number>();
  for (const b of bands) {
    const code = stateOf(b);
    stateBands.set(code, (stateBands.get(code) ?? 0) + 1);
  }
  const states = rankByScore(
    [...stateVenues.entries()].map(([code, vs]) =>
      computeScene("state", code, code === "DC" ? "Washington, DC" : stateName(code), vs, stateBands.get(code) ?? 0, [code]),
    ),
  );

  // ---- Nationwide summary -------------------------------------------------------
  const nightsOfWeek = DAY_LABELS.map((label, day) => ({
    day,
    label,
    venues: venues.filter((v) => (v.schedule.daysOfWeek ?? []).includes(day)).length,
  }));
  const busiestNight = nightsOfWeek.reduce<(typeof nightsOfWeek)[number] | null>(
    (best, n) => (!best || n.venues > best.venues ? n : best),
    null,
  );
  const styleCounts = new Map<string, number>();
  for (const v of venues) for (const s of new Set(v.styles ?? [])) styleCounts.set(s, (styleCounts.get(s) ?? 0) + 1);
  const musicSplit = { live_band: 0, both: 0, dj: 0 };
  for (const v of venues) {
    if (v.musicType === "live_band") musicSplit.live_band += 1;
    else if (v.musicType === "both") musicSplit.both += 1;
    else musicSplit.dj += 1;
  }
  const allStates = new Set([...venues.map(stateOf), ...bands.map(stateOf)]);

  return {
    generatedAt: new Date().toISOString(),
    summary: {
      venues: venues.length,
      bands: bands.length,
      states: allStates.size,
      metros: metroVenues.size,
      monthlyNights: Math.round(venues.reduce((s, v) => s + venueMonthlyNights(v), 0)),
      nightsOfWeek,
      busiestNight,
      styles: [...styleCounts]
        .map(([style, count]) => ({ style, venues: count }))
        .sort((a, b) => b.venues - a.venues || a.style.localeCompare(b.style)),
      musicSplit,
      beginnerVenues: venues.filter((v) => v.beginnerLesson).length,
    },
    metros,
    emergingMetros,
    states,
  };
}

/** URL back to the map/list filtered to a scene. */
export function browseUrl(scene: Pick<SceneStats, "kind" | "filterState" | "filterMetro">): string {
  const params = new URLSearchParams();
  if (scene.filterState) params.set("state", scene.filterState);
  if (scene.kind === "metro" && scene.filterMetro) params.set("metro", scene.filterMetro);
  params.set("view", "list");
  return "/?" + params.toString();
}

export interface StatsFilters {
  /** Selected state code, or null for All USA. */
  state: string | null;
  /** Selected metro name, or null for all metros. */
  metro: string | null;
  /** Metro's state when it should be constrained to one state; null or "*" = any state (cross-state metros). */
  metroState: string | null;
  styles: string[];
  music: MusicType[];
  /** Day of week 0 (Sunday) – 6 (Saturday), or null for any day. */
  day: number | null;
  college: boolean;
}

export const EMPTY_STATS_FILTERS: StatsFilters = {
  state: null,
  metro: null,
  metroState: null,
  styles: [],
  music: [],
  day: null,
  college: false,
};

export function statsFiltersActive(f: StatsFilters): boolean {
  return Boolean(f.state || f.metro || f.styles.length || f.music.length || f.day !== null || f.college);
}

export function statsFilterCount(f: StatsFilters): number {
  return (f.state ? 1 : 0) + (f.metro ? 1 : 0) + f.styles.length + f.music.length + (f.day !== null ? 1 : 0) + (f.college ? 1 : 0);
}

type FilterVenue = VenueLike & Partial<Pick<VenueRecord, "organizer" | "ageLimit">>;
type FilterBand = BandLike & { styles?: string[] };

const sameStyle = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function inStatsLocation(
  item: { state?: string | null; metro?: string | null; city?: string | null },
  f: StatsFilters,
): boolean {
  const st = stateOf(item);
  if (f.state && st !== f.state) return false;
  if (f.metro) {
    if (metroKey(normalizeMetro(item.metro, item.city)) !== metroKey(normalizeMetro(f.metro))) return false;
    const ms = f.metroState && f.metroState !== "*" ? f.metroState : null;
    if (ms && !f.state && st !== ms) return false;
  }
  return true;
}

/** Applies the /stats filter bar to venues (same semantics as the list view: Live Band / DJ also include "both"). */
export function filterStatsVenues<T extends FilterVenue>(venues: T[], f: StatsFilters): T[] {
  return venues.filter((v) => {
    if (!inStatsLocation(v, f)) return false;
    if (f.styles.length && !f.styles.some((s) => (v.styles ?? []).some((x) => sameStyle(x, s)))) return false;
    if (f.music.length && !f.music.some((m) => m === v.musicType || (m !== "both" && v.musicType === "both"))) return false;
    if (f.day !== null && !(v.schedule.daysOfWeek ?? []).includes(f.day)) return false;
    if (f.college && !isCollegeClub(v as unknown as VenueRecord)) return false;
    return true;
  });
}

/** Applies the /stats filter bar to bands; attribute filters keep bands only in scenes that still have matching venues. */
export function filterStatsBands<T extends FilterBand>(bands: T[], f: StatsFilters, filteredVenues: FilterVenue[]): T[] {
  const attributeFilter = Boolean(f.styles.length || f.music.length || f.day !== null || f.college);
  const liveScenes = new Set(filteredVenues.map((v) => metroKey(normalizeMetro(v.metro, v.city))));
  const djOnly = f.music.length > 0 && f.music.every((m) => m === "dj");
  return bands.filter((b) => {
    if (!inStatsLocation(b, f)) return false;
    if (djOnly) return false;
    if (f.styles.length && (b.styles ?? []).length && !f.styles.some((s) => (b.styles ?? []).some((x) => sameStyle(x, s)))) return false;
    if (attributeFilter && !liveScenes.has(metroKey(normalizeMetro(b.metro, b.city)))) return false;
    return true;
  });
}
