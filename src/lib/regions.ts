import type { LatLngBoundsLiteral } from "leaflet";
import type { VenueRecord } from "../../shared/types";
import { isCollegeClub } from "../../shared/venue-utils";

export type RegionKey = "all" | "austin" | "dfw" | "houston" | "san-antonio" | "college";

export interface Region {
  key: RegionKey;
  label: string;
  match: (venue: VenueRecord) => boolean;
}

export const REGIONS: Region[] = [
  { key: "all", label: "All Texas", match: () => true },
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
