import type { MusicType, SizeTier, Venue } from "../../shared/types";
import {
  addDays,
  diffDays,
  displayClock,
  nowForVenue,
  formatRange,
  matchInRange,
  nextOccurrence,
  socialRange,
  weekendRange,
  type CentralNow,
  type CivilDate,
  type DateRange,
  type Occurrence,
} from "../../shared/schedule";
import { isCollegeClub } from "../../shared/venue-utils";
import { regionByKey, venueState, type RegionKey } from "./regions";

export type DateMode = "any" | "tonight" | "weekend" | "date" | "range";

export interface BoundsBox {
  south: number;
  west: number;
  north: number;
  east: number;
}

export interface FilterState {
  dateMode: DateMode;
  date: CivilDate | null;
  range: DateRange | null;
  styles: string[];
  music: MusicType[];
  sizes: SizeTier[];
  beginner: boolean;
  college: boolean;
  query: string;
  region: RegionKey;
  /** Selected US state code, or null for All USA. */
  state: string | null;
  /** Selected metro within the state (or across the USA); null = all metros. */
  metro: string | null;
  /** Metro's state when picked from the All-USA top metros (metros can share names across states). */
  metroState: string | null;
  bounds: BoundsBox | null;
  /** Show only venues where this swing band plays. */
  bandId: string | null;
}

export const DEFAULT_FILTERS: FilterState = {
  dateMode: "any",
  date: null,
  range: null,
  styles: [],
  music: [],
  sizes: [],
  beginner: false,
  college: false,
  query: "",
  region: "all",
  state: null,
  metro: null,
  metroState: null,
  bounds: null,
  bandId: null,
};

const MAX_RANGE_DAYS = 120;

export function activeWindow(filters: FilterState, now: CentralNow): DateRange | null {
  switch (filters.dateMode) {
    case "tonight":
      return { from: now.date, to: now.date };
    case "weekend":
      return weekendRange(now);
    case "date":
      return filters.date ? { from: filters.date, to: filters.date } : null;
    case "range": {
      if (!filters.range) return null;
      const { from, to } = filters.range;
      return diffDays(from, to) > MAX_RANGE_DAYS ? { from, to: addDays(from, MAX_RANGE_DAYS) } : { from, to };
    }
    default:
      return null;
  }
}

export function windowLabel(filters: FilterState, now: CentralNow): string {
  const window = activeWindow(filters, now);
  if (filters.dateMode === "tonight") return "tonight";
  if (filters.dateMode === "weekend" && window) return `this weekend (${formatRange(window)})`;
  if (window) return `on ${formatRange(window)}`;
  return "any day";
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "");
}

function searchText(venue: Venue): string {
  return normalize(
    [
      venue.name,
      venue.organizer,
      venue.city,
      venue.metro,
      venue.address,
      venue.musicNotes ?? "",
      venue.description ?? "",
      venue.styles.join(" "),
      (venue.bands ?? []).map((b) => b.name + " " + b.subgenre).join(" "),
      venue.youtubeVideos.map((v) => v.title).join(" "),
    ].join(" | "),
  );
}

const searchCache = new WeakMap<Venue, string>();

export function matchesQuery(venue: Venue, query: string): boolean {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return true;
  let text = searchCache.get(venue);
  if (!text) {
    text = searchText(venue);
    searchCache.set(venue, text);
  }
  return terms.every((t) => text.includes(t));
}

function matchesMusic(venue: Venue, music: MusicType[]): boolean {
  if (music.length === 0) return true;
  // "Live Band" and "DJ" include nights that feature both.
  return music.some((m) => m === venue.musicType || (m !== "both" && venue.musicType === "both"));
}

export function passesAttributes(venue: Venue, filters: FilterState): boolean {
  if (filters.styles.length && !filters.styles.some((s) => venue.styles.includes(s))) return false;
  if (!matchesMusic(venue, filters.music)) return false;
  if (filters.sizes.length && !filters.sizes.includes(venue.sizeTier)) return false;
  if (filters.beginner && !venue.beginnerLesson) return false;
  if (filters.college && !isCollegeClub(venue)) return false;
  if (filters.bandId && !(venue.bands ?? []).some((b) => b.id === filters.bandId)) return false;
  return matchesQuery(venue, filters.query);
}

export function inBounds(venue: Venue, bounds: BoundsBox | null): boolean {
  if (!bounds) return true;
  return venue.lat >= bounds.south && venue.lat <= bounds.north && venue.lng >= bounds.west && venue.lng <= bounds.east;
}

export type DateStatus = "confirmed" | "possible" | "inactive";

export interface VenueResult {
  venue: Venue;
  /** The occurrence used for display: inside the date window, or simply the next one. */
  occurrence: Occurrence | null;
  status: DateStatus;
  passes: boolean;
  inRegion: boolean;
  inArea: boolean;
  /** Shown in the list. */
  listed: boolean;
}

export interface Results {
  all: VenueResult[];
  listed: VenueResult[];
  confirmedCount: number;
  possibleCount: number;
  window: DateRange | null;
}

const SIZE_RANK: Record<SizeTier, number> = { large: 0, medium: 1, small: 2 };

function compareResults(a: VenueResult, b: VenueResult): number {
  const ad = a.occurrence?.date ?? "9999-12-31";
  const bd = b.occurrence?.date ?? "9999-12-31";
  if (a.status !== b.status) {
    if (a.status === "confirmed") return -1;
    if (b.status === "confirmed") return 1;
  }
  if (ad !== bd) return ad < bd ? -1 : 1;
  const at = socialRange(a.venue).start ?? 24 * 60;
  const bt = socialRange(b.venue).start ?? 24 * 60;
  if (at !== bt) return at - bt;
  if (a.venue.sizeTier !== b.venue.sizeTier) return SIZE_RANK[a.venue.sizeTier] - SIZE_RANK[b.venue.sizeTier];
  return a.venue.name.localeCompare(b.venue.name);
}

export function computeResults(venues: Venue[], filters: FilterState, now: CentralNow): Results {
  // Header/label window uses the display clock (selected state or viewer zone); each venue is
  // matched against the window computed in its own state time zone.
  const window = activeWindow(filters, displayClock(now, filters.state).now);
  const region = regionByKey(filters.region);
  const all: VenueResult[] = venues.map((venue) => {
    const venueWindow = activeWindow(filters, nowForVenue(venue, now));
    const occurrence = venueWindow
      ? matchInRange(venue, venueWindow.from, venueWindow.to, now)
      : nextOccurrence(venue, now);
    let status: DateStatus;
    if (window) status = occurrence ? occurrence.certainty : "inactive";
    else status = occurrence?.certainty === "possible" ? "possible" : "confirmed";
    const passes = passesAttributes(venue, filters);
    const inState = !filters.state || venueState(venue) === filters.state;
    const inMetro =
      !filters.metro ||
      (venue.metro === filters.metro && (!filters.metroState || venueState(venue) === filters.metroState));
    const inRegion = region.match(venue) && inState && inMetro;
    const inArea = inBounds(venue, filters.bounds);
    return {
      venue,
      occurrence,
      status,
      passes,
      inRegion,
      inArea,
      listed: passes && inRegion && inArea && status !== "inactive",
    };
  });
  const listed = all.filter((r) => r.listed).sort(compareResults);
  return {
    all,
    listed,
    confirmedCount: listed.filter((r) => r.status === "confirmed").length,
    possibleCount: listed.filter((r) => r.status === "possible").length,
    window,
  };
}

export function activeFilterCount(filters: FilterState): number {
  return (
    filters.styles.length +
    filters.music.length +
    filters.sizes.length +
    (filters.beginner ? 1 : 0) +
    (filters.college ? 1 : 0)
  );
}
