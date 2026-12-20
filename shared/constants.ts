import type { CrowdOption, FloorOption, MusicType, ReportKind, SizeTier } from "./types";

export const DANCE_STYLES = [
  "Lindy Hop",
  "East Coast Swing",
  "Balboa",
  "Blues",
  "West Coast Swing",
  "Shag",
  "Country Swing",
] as const;

/** Styles a submitter can tag; the seed data also uses Charleston (Country Swing is filterable and submittable). */
export const SUBMIT_STYLES = [...DANCE_STYLES, "Charleston"] as const;

export const MUSIC_TYPES: { value: MusicType; label: string; short: string }[] = [
  { value: "live_band", label: "Live Band", short: "Live band" },
  { value: "dj", label: "DJ", short: "DJ" },
  { value: "both", label: "Both", short: "Band + DJ" },
];

export const SIZE_TIERS: { value: SizeTier; label: string; hint: string }[] = [
  { value: "large", label: "Large", hint: "Big halls & ballrooms" },
  { value: "medium", label: "Medium", hint: "Studios & clubs" },
  { value: "small", label: "Small", hint: "Intimate rooms" },
];

export const CROWD_OPTIONS: CrowdOption[] = ["<40", "40–100", "100–200", "200+"];
export const FLOOR_OPTIONS: FloorOption[] = ["Sprung Wood", "Hardwood", "Concrete / Bar Floor"];

export const VENUE_TYPES: { value: string; label: string }[] = [
  { value: "hall", label: "Dance hall" },
  { value: "ballroom", label: "Ballroom" },
  { value: "studio", label: "Studio" },
  { value: "bar", label: "Bar / music venue" },
  { value: "community_center", label: "Community / campus space" },
  { value: "other", label: "Other" },
];

export const REPORT_KINDS: { value: ReportKind; label: string; hint: string }[] = [
  { value: "night_change", label: "Moved to a different night", hint: "e.g. now on Fridays" },
  { value: "time_change", label: "Times changed", hint: "Lesson or social start/end" },
  { value: "moved", label: "Moved to a new venue", hint: "New address or room" },
  { value: "cancelled", label: "Cancelled / no longer running", hint: "The dance has ended" },
  { value: "paused", label: "On a break", hint: "Holiday, semester break, hiatus" },
  { value: "missing_info", label: "Add missing info", hint: "Cover, parking, links…" },
  { value: "other", label: "Something else", hint: "Anything dancers should know" },
];

export const WEEKDAY_SHORT = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
export const WEEKDAY_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
export const ORDINALS = ["", "1st", "2nd", "3rd", "4th", "5th"];

export const TIME_ZONE = "America/Chicago";
