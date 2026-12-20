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
