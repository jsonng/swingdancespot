export interface GeoPoint {
  lat: number;
  lng: number;
}

export type MaybeGeoPoint = {
  lat?: number | null;
  lng?: number | null;
};

export const NEARBY_EVENTS_RADIUS_MILES = 30;

export function hasCoordinates(p: MaybeGeoPoint | null | undefined): p is GeoPoint {
  return !!p && typeof p.lat === "number" && typeof p.lng === "number" &&
    Number.isFinite(p.lat) && Number.isFinite(p.lng) &&
    Math.abs(p.lat) <= 90 && Math.abs(p.lng) <= 180 &&
    !(p.lat === 0 && p.lng === 0);
}

/** Great-circle distance in miles. Returns Infinity when either point has no usable coordinates. */
export function haversineMiles(a: MaybeGeoPoint, b: MaybeGeoPoint): number {
  if (!hasCoordinates(a) || !hasCoordinates(b)) return Infinity;
  const rad = Math.PI / 180;
  const dLat = (b.lat - a.lat) * rad;
  const dLng = (b.lng - a.lng) * rad;
  const h = Math.sin(dLat / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(dLng / 2) ** 2;
  return 3958.8 * 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
}

/** Items within the radius (inclusive), preserving input order and crossing state lines. */
export function eventsWithinMiles<T extends MaybeGeoPoint>(
  origin: MaybeGeoPoint,
  events: readonly T[],
  miles: number = NEARBY_EVENTS_RADIUS_MILES,
): Array<{ event: T; distanceMiles: number }> {
  const result: Array<{ event: T; distanceMiles: number }> = [];
  for (const event of events) {
    const distanceMiles = haversineMiles(origin, event);
    if (distanceMiles <= miles) result.push({ event, distanceMiles });
  }
  return result;
}
