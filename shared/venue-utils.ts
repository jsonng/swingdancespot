import type { MusicType, SizeTier, VenueRecord } from "./types";

const COLLEGE_PATTERN =
  /\b(college|campus|universit(y|ies)|semesters?|student club|student organi[sz]ation|UC Davis|UTSA|UT Dallas|Texas A&M|TAMU|Texas Tech|TTU)\b/i;

/**
 * The seed data has no explicit college flag, so campus clubs are recognised from
 * the organizer, age-limit and schedule text (e.g. "College / campus community",
 * "during TAMU Fall/Spring semesters"). Community submissions carry the flag.
 */
export function isCollegeClub(venue: VenueRecord): boolean {
  if (typeof venue.isCollegeClub === "boolean") return venue.isCollegeClub;
  const haystack = [venue.organizer, venue.ageLimit ?? "", venue.schedule.scheduleSummary].join(" | ");
  return COLLEGE_PATTERN.test(haystack);
}

export function musicLabel(type: MusicType | null): string {
  if (type === null) return "";
  return type === "live_band" ? "Live band" : type === "dj" ? "DJ" : "Live band + DJ";
}

export function sizeLabel(tier: SizeTier): string {
  return tier === "large" ? "Large" : tier === "medium" ? "Medium" : "Small";
}

export function venueTypeLabel(type: string): string {
  switch (type) {
    case "hall":
      return "Dance hall";
    case "ballroom":
      return "Ballroom";
    case "studio":
      return "Studio";
    case "bar":
      return "Bar / music venue";
    case "community_center":
      return "Community / campus space";
    default:
      return type ? type.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase()) : "Venue";
  }
}

export function directionsUrl(venue: Pick<VenueRecord, "address" | "lat" | "lng">): string {
  const destination = venue.address?.trim() ? venue.address : `${venue.lat},${venue.lng}`;
  return `https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(destination)}`;
}

export function sourcePlatformLabel(platform: string): string {
  switch (platform) {
    case "official_website":
      return "Official website";
    case "instagram":
      return "Instagram";
    case "meetup":
      return "Meetup";
    case "eventbrite":
      return "Eventbrite";
    case "community_submission":
      return "Community submission";
    default:
      return platform.replace(/_/g, " ");
  }
}
