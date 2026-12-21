/** US states + DC (2-letter codes). */
export const US_STATES: Record<string, string> = {
  AL: "Alabama", AK: "Alaska", AZ: "Arizona", AR: "Arkansas", CA: "California", CO: "Colorado",
  CT: "Connecticut", DE: "Delaware", DC: "District of Columbia", FL: "Florida", GA: "Georgia", HI: "Hawaii",
  IL: "Illinois", IN: "Indiana", IA: "Iowa", ID: "Idaho", KS: "Kansas", KY: "Kentucky", LA: "Louisiana",
  ME: "Maine", MD: "Maryland", MA: "Massachusetts", MI: "Michigan", MN: "Minnesota", MS: "Mississippi",
  MO: "Missouri", MT: "Montana", NE: "Nebraska", NV: "Nevada", NH: "New Hampshire", NJ: "New Jersey",
  NM: "New Mexico", NY: "New York", NC: "North Carolina", ND: "North Dakota", OH: "Ohio", OK: "Oklahoma",
  OR: "Oregon", PA: "Pennsylvania", RI: "Rhode Island", SC: "South Carolina", SD: "South Dakota",
  TN: "Tennessee", TX: "Texas", UT: "Utah", VT: "Vermont", VA: "Virginia", WA: "Washington",
  WV: "West Virginia", WI: "Wisconsin", WY: "Wyoming",
};

export const US_STATE_CODES = Object.keys(US_STATES);

export function isUsStateCode(value: unknown): value is string {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(US_STATES, value.toUpperCase());
}

export function stateName(code: string): string {
  return US_STATES[code.toUpperCase()] ?? code;
}

/** Normalizes a state input (code or full name) to a 2-letter code, or null if not a US state. */
export function normalizeState(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const v = value.trim();
  if (!v) return null;
  if (/^[A-Za-z]{2}$/.test(v) && isUsStateCode(v)) return v.toUpperCase();
  const lower = v.toLowerCase();
  const hit = Object.entries(US_STATES).find(([, name]) => name.toLowerCase() === lower);
  return hit ? hit[0] : null;
}

interface Box { south: number; north: number; west: number; east: number }
const inside = (b: Box, lat: number, lng: number) => lat >= b.south && lat <= b.north && lng >= b.west && lng <= b.east;

/** Generous boxes covering the 50 states + DC, used to sanity-check submitted coordinates. */
const US_BOXES: Box[] = [
  { south: 24.3, north: 49.5, west: -125.0, east: -66.8 }, // contiguous US + DC
  { south: 51.0, north: 71.6, west: -179.9, east: -129.0 }, // Alaska
  { south: 51.0, north: 55.5, west: 172.0, east: 180.0 }, // western Aleutians
  { south: 18.8, north: 22.4, west: -160.4, east: -154.7 }, // Hawaii
];

export function isInUSA(lat: number, lng: number): boolean {
  return Number.isFinite(lat) && Number.isFinite(lng) && US_BOXES.some((b) => inside(b, lat, lng));
}

/**
 * Primary IANA time zone for each US state + DC (the zone covering most of the state's
 * population where a state spans two zones, e.g. TX/FL/KY/TN/IN → their majority zone).
 */
export const STATE_TIME_ZONES: Record<string, string> = {
  AL: "America/Chicago", AK: "America/Anchorage", AZ: "America/Phoenix", AR: "America/Chicago",
  CA: "America/Los_Angeles", CO: "America/Denver", CT: "America/New_York", DE: "America/New_York",
  DC: "America/New_York", FL: "America/New_York", GA: "America/New_York", HI: "Pacific/Honolulu",
  ID: "America/Boise", IL: "America/Chicago", IN: "America/Indiana/Indianapolis", IA: "America/Chicago",
  KS: "America/Chicago", KY: "America/New_York", LA: "America/Chicago", ME: "America/New_York",
  MD: "America/New_York", MA: "America/New_York", MI: "America/Detroit", MN: "America/Chicago",
  MS: "America/Chicago", MO: "America/Chicago", MT: "America/Denver", NE: "America/Chicago",
  NV: "America/Los_Angeles", NH: "America/New_York", NJ: "America/New_York", NM: "America/Denver",
  NY: "America/New_York", NC: "America/New_York", ND: "America/Chicago", OH: "America/New_York",
  OK: "America/Chicago", OR: "America/Los_Angeles", PA: "America/New_York", RI: "America/New_York",
  SC: "America/New_York", SD: "America/Chicago", TN: "America/Chicago", TX: "America/Chicago",
  UT: "America/Denver", VT: "America/New_York", VA: "America/New_York", WA: "America/Los_Angeles",
  WV: "America/New_York", WI: "America/Chicago", WY: "America/Denver",
};

/** IANA time zone for a venue's state; unknown/missing states fall back to Central Time. */
export function getStateTimeZone(stateCode?: string | null): string {
  if (typeof stateCode !== "string") return "America/Chicago";
  return STATE_TIME_ZONES[stateCode.trim().toUpperCase()] ?? "America/Chicago";
}

const tzLabelFormatters = new Map<string, Intl.DateTimeFormat>();

/** Friendly zone name, e.g. "America/Los_Angeles" → "Pacific Time". */
export function timeZoneLabel(timeZone: string, at: Date = new Date()): string {
  const known: Record<string, string> = {
    "America/Los_Angeles": "Pacific Time",
    "America/Denver": "Mountain Time",
    "America/Boise": "Mountain Time",
    "America/Phoenix": "Arizona Time",
    "America/Chicago": "Central Time",
    "America/New_York": "Eastern Time",
    "America/Detroit": "Eastern Time",
    "America/Indiana/Indianapolis": "Eastern Time",
    "America/Anchorage": "Alaska Time",
    "Pacific/Honolulu": "Hawaii Time",
  };
  if (known[timeZone]) return known[timeZone];
  try {
    let fmt = tzLabelFormatters.get(timeZone);
    if (!fmt) {
      fmt = new Intl.DateTimeFormat("en-US", { timeZone, timeZoneName: "long" });
      tzLabelFormatters.set(timeZone, fmt);
    }
    const part = fmt
      .formatToParts(at)
      .find((p) => p.type === "timeZoneName")?.value;
    return part ? part.replace(/ (Standard|Daylight) Time$/, " Time") : timeZone;
  } catch {
    return timeZone;
  }
}
