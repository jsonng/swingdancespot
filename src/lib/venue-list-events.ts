import type { SpecialEvent } from "../../shared/types";

export interface VenueListSpecialEvents {
  /** Matching linked events shown as badges on venue cards that are currently listed. */
  badgesByVenue: Map<string, SpecialEvent[]>;
  /** Matching events with no listed venue card (standalone, or linked to a venue hidden by filters), as their own cards. */
  cards: SpecialEvent[];
}

/**
 * Split the Special Events that match the active filters for the Venues list (default-on):
 * linked events whose venue card is listed stay as badges on that card; every other matching
 * event becomes its own Special Event card, so each event appears exactly once.
 */
export function splitVenueListSpecialEvents(
  matching: SpecialEvent[],
  listedVenueIds: Iterable<string>,
): VenueListSpecialEvents {
  const listed = listedVenueIds instanceof Set ? listedVenueIds : new Set(listedVenueIds);
  const badgesByVenue = new Map<string, SpecialEvent[]>();
  const cards: SpecialEvent[] = [];
  for (const ev of matching) {
    if (ev.venueId && listed.has(ev.venueId)) {
      const list = badgesByVenue.get(ev.venueId) ?? [];
      list.push(ev);
      badgesByVenue.set(ev.venueId, list);
    } else {
      cards.push(ev);
    }
  }
  const byDate = (a: SpecialEvent, b: SpecialEvent) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title);
  for (const list of badgesByVenue.values()) list.sort(byDate);
  cards.sort(byDate);
  return { badgesByVenue, cards };
}

/** Short label for dance-floor vs concert-only tags, or null when the event has neither. */
export function eventFloorLabel(event: Pick<SpecialEvent, "tags">): string | null {
  const tags = event.tags ?? [];
  if (tags.includes("concert-only")) return "Concert only";
  if (tags.includes("dance-floor")) return "Dance floor";
  return null;
}
