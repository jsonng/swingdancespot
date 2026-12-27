/**
 * Approximate Texas city centers, used to place community submissions that don't
 * include coordinates and to assign them to a metro scene.
 */
export interface TexasCity {
  name: string;
  metro: string;
  lat: number;
  lng: number;
}

export interface OklahomaCity {
  name: string;
  metro: string;
  lat: number;
  lng: number;
}

const AUSTIN = "Austin";
const DFW = "Dallas-Fort Worth";
const HOUSTON = "Houston";
const SAN_ANTONIO = "San Antonio";
const COLLEGE_STATION = "College Station";

export const TEXAS_CITIES: TexasCity[] = [
  { name: "Austin", metro: AUSTIN, lat: 30.2672, lng: -97.7431 },
  { name: "Round Rock", metro: AUSTIN, lat: 30.5083, lng: -97.6789 },
  { name: "Cedar Park", metro: AUSTIN, lat: 30.5052, lng: -97.8203 },
  { name: "Georgetown", metro: AUSTIN, lat: 30.6333, lng: -97.6779 },
  { name: "Pflugerville", metro: AUSTIN, lat: 30.4394, lng: -97.62 },
  { name: "Leander", metro: AUSTIN, lat: 30.5788, lng: -97.8531 },
  { name: "Kyle", metro: AUSTIN, lat: 29.9891, lng: -97.8772 },
  { name: "San Marcos", metro: AUSTIN, lat: 29.8833, lng: -97.9414 },
  { name: "Bastrop", metro: AUSTIN, lat: 30.1105, lng: -97.3153 },
  { name: "Dripping Springs", metro: AUSTIN, lat: 30.1902, lng: -98.0867 },
  { name: "Lockhart", metro: AUSTIN, lat: 29.8849, lng: -97.67 },
  { name: "Dallas", metro: DFW, lat: 32.7767, lng: -96.797 },
  { name: "Fort Worth", metro: DFW, lat: 32.7555, lng: -97.3308 },
  { name: "Arlington", metro: DFW, lat: 32.7357, lng: -97.1081 },
  { name: "Plano", metro: DFW, lat: 33.0198, lng: -96.6989 },
  { name: "Irving", metro: DFW, lat: 32.814, lng: -96.9489 },
  { name: "Garland", metro: DFW, lat: 32.9126, lng: -96.6389 },
  { name: "Frisco", metro: DFW, lat: 33.1507, lng: -96.8236 },
  { name: "McKinney", metro: DFW, lat: 33.1972, lng: -96.6398 },
  { name: "Denton", metro: DFW, lat: 33.2148, lng: -97.1331 },
  { name: "Richardson", metro: DFW, lat: 32.9483, lng: -96.7299 },
  { name: "Carrollton", metro: DFW, lat: 32.9537, lng: -96.8903 },
  { name: "Addison", metro: DFW, lat: 32.9618, lng: -96.8292 },
  { name: "Allen", metro: DFW, lat: 33.1032, lng: -96.6706 },
  { name: "Grapevine", metro: DFW, lat: 32.9343, lng: -97.0781 },
  { name: "Lewisville", metro: DFW, lat: 33.0462, lng: -96.9942 },
  { name: "Flower Mound", metro: DFW, lat: 33.0146, lng: -97.0969 },
  { name: "Mesquite", metro: DFW, lat: 32.7668, lng: -96.5992 },
  { name: "Grand Prairie", metro: DFW, lat: 32.7459, lng: -96.9978 },
  { name: "Mansfield", metro: DFW, lat: 32.5632, lng: -97.1417 },
  { name: "Keller", metro: DFW, lat: 32.9346, lng: -97.2517 },
  { name: "Rockwall", metro: DFW, lat: 32.9312, lng: -96.4597 },
  { name: "Weatherford", metro: DFW, lat: 32.7593, lng: -97.7973 },
  { name: "Houston", metro: HOUSTON, lat: 29.7604, lng: -95.3698 },
  { name: "The Woodlands", metro: HOUSTON, lat: 30.1658, lng: -95.4613 },
  { name: "Sugar Land", metro: HOUSTON, lat: 29.6197, lng: -95.6349 },
  { name: "Katy", metro: HOUSTON, lat: 29.7858, lng: -95.8245 },
  { name: "Pasadena", metro: HOUSTON, lat: 29.6911, lng: -95.2091 },
  { name: "Pearland", metro: HOUSTON, lat: 29.5636, lng: -95.286 },
  { name: "League City", metro: HOUSTON, lat: 29.5075, lng: -95.0949 },
  { name: "Galveston", metro: HOUSTON, lat: 29.3013, lng: -94.7977 },
  { name: "Conroe", metro: HOUSTON, lat: 30.3119, lng: -95.456 },
  { name: "Spring", metro: HOUSTON, lat: 30.0799, lng: -95.4172 },
  { name: "Cypress", metro: HOUSTON, lat: 29.9691, lng: -95.6972 },
  { name: "Tomball", metro: HOUSTON, lat: 30.0972, lng: -95.6161 },
  { name: "Humble", metro: HOUSTON, lat: 29.9988, lng: -95.2622 },
  { name: "Baytown", metro: HOUSTON, lat: 29.7355, lng: -94.9774 },
  { name: "San Antonio", metro: SAN_ANTONIO, lat: 29.4241, lng: -98.4936 },
  { name: "New Braunfels", metro: SAN_ANTONIO, lat: 29.703, lng: -98.1245 },
  { name: "Boerne", metro: SAN_ANTONIO, lat: 29.7947, lng: -98.732 },
  { name: "Schertz", metro: SAN_ANTONIO, lat: 29.5522, lng: -98.2697 },
  { name: "Seguin", metro: SAN_ANTONIO, lat: 29.5688, lng: -97.9647 },
  { name: "Helotes", metro: SAN_ANTONIO, lat: 29.578, lng: -98.6897 },
  { name: "College Station", metro: COLLEGE_STATION, lat: 30.628, lng: -96.3344 },
  { name: "Bryan", metro: COLLEGE_STATION, lat: 30.6744, lng: -96.37 },
  { name: "Lubbock", metro: "Lubbock", lat: 33.5779, lng: -101.8552 },
  { name: "El Paso", metro: "El Paso", lat: 31.7619, lng: -106.485 },
  { name: "Waco", metro: "Waco", lat: 31.5493, lng: -97.1467 },
  { name: "Killeen", metro: "Killeen–Temple", lat: 31.1171, lng: -97.7278 },
  { name: "Temple", metro: "Killeen–Temple", lat: 31.0982, lng: -97.3428 },
  { name: "Corpus Christi", metro: "Corpus Christi", lat: 27.8006, lng: -97.3964 },
  { name: "Amarillo", metro: "Amarillo", lat: 35.222, lng: -101.8313 },
  { name: "Midland", metro: "Midland–Odessa", lat: 31.9973, lng: -102.0779 },
  { name: "Odessa", metro: "Midland–Odessa", lat: 31.8457, lng: -102.3676 },
  { name: "Abilene", metro: "Abilene", lat: 32.4487, lng: -99.7331 },
  { name: "San Angelo", metro: "San Angelo", lat: 31.4638, lng: -100.437 },
  { name: "Tyler", metro: "Tyler", lat: 32.3513, lng: -95.3011 },
  { name: "Longview", metro: "Longview", lat: 32.5007, lng: -94.7405 },
  { name: "Nacogdoches", metro: "Nacogdoches", lat: 31.6035, lng: -94.6555 },
  { name: "Huntsville", metro: "Huntsville", lat: 30.7235, lng: -95.5508 },
  { name: "Beaumont", metro: "Beaumont", lat: 30.0802, lng: -94.1266 },
  { name: "Victoria", metro: "Victoria", lat: 28.8053, lng: -97.0036 },
  { name: "Laredo", metro: "Laredo", lat: 27.5306, lng: -99.4803 },
  { name: "McAllen", metro: "Rio Grande Valley", lat: 26.2034, lng: -98.23 },
  { name: "Brownsville", metro: "Rio Grande Valley", lat: 25.9017, lng: -97.4975 },
  { name: "Wichita Falls", metro: "Wichita Falls", lat: 33.9137, lng: -98.4934 },
  { name: "Sherman", metro: "Sherman–Denison", lat: 33.6357, lng: -96.6089 },
  { name: "Kerrville", metro: "Hill Country", lat: 30.0474, lng: -99.1403 },
  { name: "Fredericksburg", metro: "Hill Country", lat: 30.2752, lng: -98.872 },
  { name: "Stephenville", metro: "Stephenville", lat: 32.2207, lng: -98.2023 },
];

export const OKLAHOMA_CITIES: OklahomaCity[] = [
  { name: "Oklahoma City", metro: "Oklahoma City", lat: 35.4676, lng: -97.5164 },
  { name: "Edmond", metro: "Oklahoma City", lat: 35.6528, lng: -97.4781 },
  { name: "Midwest City", metro: "Oklahoma City", lat: 35.4495, lng: -97.3967 },
  { name: "Norman", metro: "Oklahoma City", lat: 35.2226, lng: -97.4395 },
  { name: "Moore", metro: "Oklahoma City", lat: 35.3395, lng: -97.4867 },
  { name: "Yukon", metro: "Oklahoma City", lat: 35.5067, lng: -97.7625 },
  { name: "Guthrie", metro: "Oklahoma City", lat: 35.8773, lng: -97.4253 },
  { name: "Tulsa", metro: "Tulsa", lat: 36.1540, lng: -95.9928 },
  { name: "Broken Arrow", metro: "Tulsa", lat: 36.0526, lng: -95.7908 },
  { name: "Owasso", metro: "Tulsa", lat: 36.2695, lng: -95.8547 },
  { name: "Bixby", metro: "Tulsa", lat: 35.9420, lng: -95.8833 },
  { name: "Stillwater", metro: "Stillwater", lat: 36.1156, lng: -97.0584 },
  { name: "Lawton", metro: "Lawton", lat: 34.6036, lng: -98.3959 },
  { name: "Enid", metro: "Enid", lat: 36.3956, lng: -97.8784 },
  { name: "Bartlesville", metro: "Bartlesville", lat: 36.7473, lng: -95.9808 },
  { name: "Muskogee", metro: "Muskogee", lat: 35.7479, lng: -95.3697 },
];

/** Rough bounding box for Texas, used to sanity-check submitted coordinates. */
export const TEXAS_BOUNDS = { south: 25.8, north: 36.6, west: -106.7, east: -93.5 };
export const OKLAHOMA_BOUNDS = { south: 33.6, north: 37.1, west: -103.0, east: -94.4 };

export function normalizeCityName(value: string): string {
  return value
    .toLowerCase()
    .replace(/,?\s*(tx|texas)\.?$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function findCity(value: string): TexasCity | null {
  const key = normalizeCityName(value);
  return TEXAS_CITIES.find((c) => normalizeCityName(c.name) === key) ?? null;
}

export function normalizeOklahomaCityName(value: string): string {
  return value
    .toLowerCase()
    .replace(/,?\s*(ok|oklahoma)\.?$/i, "")
    .replace(/\s+/g, " ")
    .trim();
}

export function findOklahomaCity(value: string): OklahomaCity | null {
  const key = normalizeOklahomaCityName(value);
  return OKLAHOMA_CITIES.find((c) => normalizeOklahomaCityName(c.name) === key) ?? null;
}

function distanceKm(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(bLat - aLat);
  const dLng = toRad(bLng - aLng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(h));
}

export function nearestCity(lat: number, lng: number): { city: TexasCity; km: number } {
  let best = TEXAS_CITIES[0];
  let bestKm = Infinity;
  for (const city of TEXAS_CITIES) {
    const km = distanceKm(lat, lng, city.lat, city.lng);
    if (km < bestKm) {
      best = city;
      bestKm = km;
    }
  }
  return { city: best, km: bestKm };
}

export function isInTexas(lat: number, lng: number): boolean {
  return (
    lat >= TEXAS_BOUNDS.south && lat <= TEXAS_BOUNDS.north && lng >= TEXAS_BOUNDS.west && lng <= TEXAS_BOUNDS.east
  );
}

export function isInOklahoma(lat: number, lng: number): boolean {
  return (
    lat >= OKLAHOMA_BOUNDS.south &&
    lat <= OKLAHOMA_BOUNDS.north &&
    lng >= OKLAHOMA_BOUNDS.west &&
    lng <= OKLAHOMA_BOUNDS.east
  );
}

export function resolveOklahomaLocation(
  city: string,
  lat?: number | null,
  lng?: number | null,
): ResolvedLocation | null {
  const known = findOklahomaCity(city);
  if (typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng)) {
    if (!isInOklahoma(lat, lng)) return null;
    return { lat, lng, metro: known?.metro ?? city.trim(), approximate: false };
  }
  if (!known) return null;
  return { lat: known.lat, lng: known.lng, metro: known.metro, approximate: true };
}

export interface ResolvedLocation {
  lat: number;
  lng: number;
  metro: string;
  approximate: boolean;
}

/**
 * Uses explicit coordinates when given; otherwise falls back to the city center.
 * Returns null when neither is usable.
 */
export function resolveLocation(city: string, lat?: number | null, lng?: number | null): ResolvedLocation | null {
  const known = findCity(city);
  if (typeof lat === "number" && typeof lng === "number" && Number.isFinite(lat) && Number.isFinite(lng)) {
    if (!isInTexas(lat, lng)) return null;
    const metro = known?.metro ?? (() => {
      const near = nearestCity(lat, lng);
      return near.km <= 60 ? near.city.metro : city.trim();
    })();
    return { lat, lng, metro, approximate: false };
  }
  if (!known) return null;
  return { lat: known.lat, lng: known.lng, metro: known.metro, approximate: true };
}
