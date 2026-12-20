import { isInUSA } from "../shared/states";

export interface GeocodeResult {
  lat: number;
  lng: number;
}

/** Looks up a street address; resolves null on any failure so submissions never fail. */
export type Geocoder = (address: string, city: string, state?: string) => Promise<GeocodeResult | null>;

const NOMINATIM = "https://nominatim.openstreetmap.org/search";

export const nominatimGeocode: Geocoder = async (address, city, state = "TX") => {
  try {
    const q = [address, city, state || "TX"].map((s) => s.trim()).filter(Boolean).join(", ");
    const url = `${NOMINATIM}?format=json&limit=1&countrycodes=us&q=${encodeURIComponent(q)}`;
    const res = await fetch(url, {
      headers: { "User-Agent": "SwingDanceSpot/1.0", Accept: "application/json" },
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { lat?: string; lon?: string }[];
    const first = Array.isArray(body) ? body[0] : undefined;
    if (!first) return null;
    const lat = Number(first.lat);
    const lng = Number(first.lon);
    if (!Number.isFinite(lat) || !Number.isFinite(lng) || !isInUSA(lat, lng)) return null;
    return { lat, lng };
  } catch {
    return null;
  }
};

/** Live Nominatim in production/dev; disabled under tests so they stay fast and deterministic. */
export function defaultGeocoder(): Geocoder | null {
  if (process.env.VITEST || process.env.NODE_ENV === "test" || process.env.SWINGMAP_DISABLE_GEOCODE === "1") return null;
  return nominatimGeocode;
}
