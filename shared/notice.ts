import { clockFromInstant, nowForVenue, type CentralNow } from "./schedule";
import type { VenueRecord } from "./types";

type NoticeVenue = Pick<VenueRecord, "notice" | "noticeUntil" | "schedule"> & { state?: string | null };

/** Returns the venue notice until the end of noticeUntil, in the venue's local time zone. */
export function activeNotice(venue: NoticeVenue, now?: CentralNow | Date): string | null {
  const text = typeof venue.notice === "string" ? venue.notice.trim() : "";
  if (!text) return null;
  if (venue.noticeUntil) {
    const clock = !now || now instanceof Date ? clockFromInstant(now ?? new Date()) : now;
    if (nowForVenue(venue, clock).date > venue.noticeUntil) return null;
  }
  return text;
}
