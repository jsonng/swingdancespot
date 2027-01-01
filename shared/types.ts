export type SizeTier = "large" | "medium" | "small";
export type MusicType = "live_band" | "dj" | "both";
export type Frequency = "weekly" | "monthly" | "select_dates";

export interface Schedule {
  frequency: Frequency | string;
  /** 0 = Sunday … 6 = Saturday */
  daysOfWeek: number[];
  /** Nth occurrence of the weekday within the month (1–5). */
  weekOfMonth?: number[];
  lessonTime: string | null;
  socialTime: string | null;
  scheduleSummary: string;
  /** Specific dates (ISO YYYY-MM-DD) when this venue's recurring dance is cancelled. */
  excludedDates?: string[];
}

export interface YouTubeVideo {
  videoId: string;
  title: string;
  url: string;
}

/** Venue record exactly as it appears in the seed dataset. */
export interface VenueRecord {
  id: string;
  name: string;
  organizer: string;
  city: string;
  metro: string;
  /** 2-letter US state code, e.g. 'TX', 'NY', 'CA'. */
  state: string;
  address: string;
  lat: number;
  lng: number;
  venueType: string;
  sizeTier: SizeTier;
  crowdSizeLabel: string | null;
  floorType: string | null;
  styles: string[];
  /** Null when the organizer has not published the music details. */
  musicType: MusicType | null;
  musicNotes: string | null;
  schedule: Schedule;
  beginnerLesson: boolean;
  lessonNotes: string | null;
  coverCharge: string | null;
  ageLimit: string | null;
  parkingNotes: string | null;
  website: string | null;
  calendarUrl: string | null;
  sourcePlatform: string;
  lastVerified: string;
  youtubeVideos: YouTubeVideo[];
  description: string | null;
  /** Show the venue description on the compact venue card as well as in details. */
  showDescriptionOnCard?: boolean;
  /** Optional temporary notice shown prominently on the venue. */
  notice?: string | null;
  /** Last day (ISO YYYY-MM-DD, venue local time) to show the notice. Hidden after this date. */
  noticeUntil?: string | null;
  /** Only present on community submissions. */
  isCollegeClub?: boolean;
  locationApproximate?: boolean;
  submittedBy?: string | null;
}

export type CrowdOption = "<40" | "40–100" | "100–200" | "200+";
export type FloorOption = "Sprung Wood" | "Hardwood" | "Concrete / Bar Floor";
export type TagKind = "crowd" | "floor";

export type ReportKind =
  | "night_change"
  | "time_change"
  | "moved"
  | "cancelled"
  | "paused"
  | "missing_info"
  | "other";

export interface CommunityReport {
  id: number;
  kind: ReportKind;
  details: string;
  field: string | null;
  effectiveDate: string | null;
  reporterName: string | null;
  createdAt: string;
}

export interface CommunityInfo {
  confirmCount: number;
  lastConfirmedAt: string | null;
  crowdVotes: Record<string, number>;
  floorVotes: Record<string, number>;
  reports: CommunityReport[];
  mine: {
    confirmedAt: string | null;
    crowdVote: string | null;
    floorVote: string | null;
  };
}

export interface Venue extends VenueRecord {
  origin: "seed" | "community";
  submittedAt: string | null;
  community: CommunityInfo;
  /** Swing bands with a verified gig at this venue (added by the API). */
  bands?: VenueBandSummary[];
}

/** One appearance of a swing band at a venue or event. */
export interface BandGig {
  /** Special event that already lists this same gig. */
  specialEventId?: string;
  /** Nth occurrence of dayOfWeek in the month, for monthly gigs with a confirmed recurrence. */
  weekOfMonth?: number[];
  /** SwingDanceSpot venue id, or null when the gig is at a place not on SwingDanceSpot. */
  venueId: string | null;
  venueName: string;
  city: string;
  frequency: string;
  dayOfWeek: string | null;
  startTime: string | null;
  endTime: string | null;
  scheduleText: string;
  cover: string | null;
  notes: string | null;
}

/** A verified swing band and where it plays. */
export interface Band {
  id: string;
  name: string;
  city: string;
  metro: string;
  /** 2-letter US state code, e.g. 'TX'. */
  state: string;
  styles: string[];
  subgenre: string;
  bio: string | null;
  members: string[];
  website: string | null;
  instagram: string | null;
  gigs: BandGig[];
  sourceUrl: string | null;
  lastVerified: string | null;
}

/** Compact band reference attached to a venue. */
export interface VenueBandSummary {
  id: string;
  name: string;
  scheduleText: string;
  subgenre: string;
}

export interface SubmitDanceInput {
  name: string;
  organizer: string;
  city: string;
  /** 2-letter US state code; defaults to 'TX' when omitted. */
  state?: string | null;
  /** Optional metro / scene name; defaults to the city (or a known Texas metro). */
  metro?: string | null;
  address: string;
  lat?: number | null;
  lng?: number | null;
  venueType: string;
  sizeTier: SizeTier;
  frequency: Frequency;
  daysOfWeek: number[];
  weekOfMonth?: number[];
  lessonStart?: string | null;
  lessonEnd?: string | null;
  socialStart: string;
  socialEnd?: string | null;
  styles: string[];
  musicType: MusicType;
  musicNotes?: string | null;
  beginnerLesson: boolean;
  lessonNotes?: string | null;
  coverCharge?: string | null;
  website?: string | null;
  youtubeUrl?: string | null;
  description?: string | null;
  isCollegeClub?: boolean;
  submittedBy?: string | null;
}

export interface ReportInput {
  kind: ReportKind;
  details: string;
  field?: string | null;
  effectiveDate?: string | null;
  reporterName?: string | null;
}

export type ModerationStatus = "approved" | "pending" | "rejected";
export type SubmissionFilter = ModerationStatus | "all";

/** A community submission as seen in the admin moderation queue. */
export interface AdminSubmission extends Venue {
  submittedAt: string;
  submittedBy: string | null;
  moderationStatus: ModerationStatus;
  reviewedAt: string | null;
  reviewNote: string | null;
}

/** A community report as seen in the admin moderation queue. */
export interface AdminReport extends CommunityReport {
  venueId: string;
  venueName: string;
  venueCity: string;
  venueVisible: boolean;
}

/** GET /api/regions response: active states and their metros (approved venues only). */
export interface RegionMetro {
  name: string;
  count: number;
}
export interface RegionState {
  code: string;
  name: string;
  count: number;
  metros: RegionMetro[];
}
export interface RegionsResponse {
  states: RegionState[];
  totalVenues: number;
}

export type SpecialEventType =
  | "holiday_dance"
  | "festival"
  | "exchange"
  | "workshop"
  | "special_social";

/** A standalone one-off or holiday swing dance event (e.g. NYE party, weekend festival). */
export interface SpecialEvent {
  id: string;
  title: string;
  eventType: SpecialEventType;
  organizer: string;
  venueName: string;
  venueId: string | null;
  city: string;
  metro: string;
  /** 2-letter US state code, e.g. 'TX', 'CA'. */
  state: string;
  address: string;
  lat: number;
  lng: number;
  /** ISO YYYY-MM-DD start date */
  date: string;
  /** ISO YYYY-MM-DD end date for multi-day events, or null for single-day */
  endDate: string | null;
  lessonTime: string | null;
  startTime: string | null;
  endTime: string | null;
  /** Start and end times are the opening and closing times of a multi-day event, not daily hours. */
  timesSpanEvent?: boolean;
  timezone: string;
  styles: string[];
  /** Null when the organizer has not published the music details. */
  musicType: MusicType | null;
  liveBand: string | null;
  coverCharge: string | null;
  ageLimit: string | null;
  ticketUrl: string | null;
  website: string | null;
  description: string | null;
  tags: string[];
  lastVerified: string;
}
