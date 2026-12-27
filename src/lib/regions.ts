import type { LatLngBoundsLiteral } from "leaflet";
import type { RegionsResponse, VenueRecord } from "../../shared/types";
import { stateName } from "../../shared/states";
import { isCollegeClub } from "../../shared/venue-utils";

/** Legacy Texas region keys kept for the "college" quick filter and existing tests. */
export type RegionKey = "all" | "austin" | "dfw" | "houston" | "san-antonio" | "college";

export interface Region {
  key: RegionKey;
  label: string;
  match: (venue: VenueRecord) => boolean;
}

export const REGIONS: Region[] = [
  { key: "all", label: "All USA", match: () => true },
  { key: "austin", label: "Austin", match: (v) => v.metro === "Austin" },
  { key: "dfw", label: "DFW", match: (v) => v.metro === "Dallas-Fort Worth" },
  { key: "houston", label: "Houston", match: (v) => v.metro === "Houston" },
  { key: "san-antonio", label: "San Antonio", match: (v) => v.metro === "San Antonio" },
  {
    key: "college",
    label: "College Scenes",
    match: (v) => isCollegeClub(v) || v.metro === "College Station" || v.metro === "Lubbock",
  },
];

export function regionByKey(key: RegionKey): Region {
  return REGIONS.find((r) => r.key === key) ?? REGIONS[0];
}

export function boundsOf(venues: Pick<VenueRecord, "lat" | "lng">[]): LatLngBoundsLiteral | null {
  if (venues.length === 0) return null;
  let s = Infinity,
    w = Infinity,
    n = -Infinity,
    e = -Infinity;
  for (const v of venues) {
    s = Math.min(s, v.lat);
    n = Math.max(n, v.lat);
    w = Math.min(w, v.lng);
    e = Math.max(e, v.lng);
  }
  return [
    [s, w],
    [n, e],
  ];
}

/** Short names for metro cluster labels on the map. */
export function metroShortName(metro: string): string {
  if (metro === "Dallas-Fort Worth") return "DFW";
  return metro;
}

export const TEXAS_VIEW: LatLngBoundsLiteral = [
  [29.2, -106.6],
  [33.8, -94.9],
];

/** Continental USA view used before venues load. */
export const USA_VIEW: LatLngBoundsLiteral = [
  [24.5, -125],
  [49.5, -66.9],
];

export function venueState(v: Pick<VenueRecord, "state">): string {
  return (v.state || "TX").toUpperCase();
}

/** "Austin, TX" */
export function cityState(city: string, state?: string | null): string {
  return `${city}, ${(state || "TX").toUpperCase()}`;
}

/** Case-insensitive alphabetical comparison for dropdown option labels. */
export function compareAlpha(a: string, b: string): number {
  return a.localeCompare(b, undefined, { sensitivity: "base" }) || a.localeCompare(b);
}

/**
 * States in alphabetical order by full state name, for the State picker dropdowns.
 * The /api/regions order (by venue count) is left unchanged for /stats and other consumers.
 */
export function statesAlphabetical<T extends { name: string }>(states: readonly T[]): T[] {
  return [...states].sort((a, b) => compareAlpha(a.name, b.name));
}

export interface MetroOption {
  state: string;
  name: string;
  count: number;
}

/** Builds the /api/regions shape client-side (fallback if the endpoint is unavailable). */
export function regionsFromVenues(venues: VenueRecord[]): RegionsResponse {
  const states = new Map<string, { count: number; metros: Map<string, number> }>();
  for (const v of venues) {
    const code = venueState(v);
    const entry = states.get(code) ?? { count: 0, metros: new Map<string, number>() };
    entry.count += 1;
    entry.metros.set(v.metro, (entry.metros.get(v.metro) ?? 0) + 1);
    states.set(code, entry);
  }
  return {
    totalVenues: venues.length,
    states: [...states]
      .map(([code, e]) => ({
        code,
        name: stateName(code),
        count: e.count,
        metros: [...e.metros]
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
      }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
  };
}

/** Metro chips: all metros of the selected state, or the top metros across the USA. */
export function metroOptions(regions: RegionsResponse, state: string | null, topN = 8): MetroOption[] {
  const all = regions.states.flatMap((s) => s.metros.map((m) => ({ state: s.code, name: m.name, count: m.count })));
  if (state) return all.filter((m) => m.state === state);
  return all.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, topN);
}

export function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

export function distanceMiles(aLat: number, aLng: number, bLat: number, bLng: number): number {
  return distanceKm(aLat, aLng, bLat, bLng) * 0.621371;
}
