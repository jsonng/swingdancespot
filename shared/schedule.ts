import { ORDINALS, TIME_ZONE, WEEKDAY_LONG, WEEKDAY_SHORT } from "./constants";
import { getStateTimeZone } from "./states";
import type { Schedule, VenueRecord } from "./types";

/** A calendar date in Central Time, formatted YYYY-MM-DD. */
export type CivilDate = string;

export interface CentralNow {
  date: CivilDate;
  /** Minutes since midnight, Central Time. */
  minutes: number;
}

export type Certainty = "confirmed" | "possible";

export interface Occurrence {
  date: CivilDate;
  certainty: Certainty;
}

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
  let formatter = zoneFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    });
    zoneFormatters.set(timeZone, formatter);
  }
  return formatter;
}

/** Wall-clock date + minutes of an instant in the given IANA time zone. */
export function zonedNow(instant: Date, timeZone: string): CentralNow {
  const parts = zoneFormatter(timeZone).formatToParts(instant);
  const get = (type: Intl.DateTimeFormatPartTypes) => parts.find((p) => p.type === type)?.value ?? "0";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    minutes: (Number(get("hour")) % 24) * 60 + Number(get("minute")),
  };
}

/**
 * The absolute instant a clock snapshot came from. Stored non-enumerably so plain
 * { date, minutes } comparisons keep working; when present, venue helpers can
 * re-express "now" in each venue's own state time zone.
 */
const INSTANT = Symbol("swingmap.instant");

export function withInstant(clock: CentralNow, instant: Date): CentralNow {
  Object.defineProperty(clock, INSTANT, { value: instant, enumerable: false, configurable: true });
  return clock;
}

export function instantOf(now: CentralNow | null | undefined): Date | null {
  const value = now ? (now as unknown as Record<symbol, unknown>)[INSTANT] : undefined;
  return value instanceof Date ? value : null;
}

/** Snapshot of "now" from a real instant (carries the instant for per-venue time zones). */
export function clockFromInstant(instant: Date, timeZone: string = TIME_ZONE): CentralNow {
  return withInstant(zonedNow(instant, timeZone), instant);
}

export function centralNow(now: Date = new Date()): CentralNow {
  return clockFromInstant(now, TIME_ZONE);
}

/**
 * "Now" as seen by a venue: in the venue's own state time zone when the clock carries
 * its instant (live app), otherwise the clock as given (plain test fixtures stay as-is).
 */
export function nowForVenue(
  venue: Pick<VenueRecord, "schedule"> & { state?: string | null },
  now: CentralNow,
): CentralNow {
  const instant = instantOf(now);
  if (!instant) return now;
  return withInstant(zonedNow(instant, getStateTimeZone(venue.state)), instant);
}

/** The browser's own IANA time zone (falls back to Central when unavailable). */
export function localTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || TIME_ZONE;
  } catch {
    return TIME_ZONE;
  }
}

/**
 * Clock used for page-level labels ("Today is …", Tonight/weekend headers): the selected
 * state's zone when one state is filtered, otherwise the viewer's own zone.
 */
export function displayClock(now: CentralNow, state?: string | null): { now: CentralNow; timeZone: string } {
  const timeZone = state ? getStateTimeZone(state) : localTimeZone();
  const instant = instantOf(now);
  if (!instant) return { now, timeZone: state ? timeZone : TIME_ZONE };
  return { now: withInstant(zonedNow(instant, timeZone), instant), timeZone };
}

export function civilToUTC(date: CivilDate): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d));
}

export function utcToCivil(date: Date): CivilDate {
  return date.toISOString().slice(0, 10);
}

/** Local-calendar Date (midnight in the browser's zone) → civil date, for date pickers. */
export function localDateToCivil(date: Date): CivilDate {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function civilToLocalDate(date: CivilDate): Date {
  const [y, m, d] = date.split("-").map(Number);
  return new Date(y, m - 1, d, 12);
}

export function isCivilDate(value: unknown): value is CivilDate {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  return utcToCivil(civilToUTC(value)) === value;
}

export function addDays(date: CivilDate, days: number): CivilDate {
  const d = civilToUTC(date);
  d.setUTCDate(d.getUTCDate() + days);
  return utcToCivil(d);
}

export function diffDays(from: CivilDate, to: CivilDate): number {
  return Math.round((civilToUTC(to).getTime() - civilToUTC(from).getTime()) / 86_400_000);
}

export function dayOfWeek(date: CivilDate): number {
  return civilToUTC(date).getUTCDay();
}

/** Which occurrence of its weekday this date is within its month (1–5). */
export function nthWeekdayOfMonth(date: CivilDate): number {
  return Math.floor((civilToUTC(date).getUTCDate() - 1) / 7) + 1;
}

/**
 * Whether a schedule has a dance on the given date. Weekly schedules and monthly
 * schedules with explicit weeks are "confirmed"; monthly-without-week and
 * select-date schedules only tell us the weekday, so matches are "possible".
 */
/** True when the venue has explicitly cancelled its dance on this date (per-venue excludedDates). */
export function isExcludedDate(schedule: Pick<Schedule, "excludedDates">, date: CivilDate): boolean {
  return Array.isArray(schedule.excludedDates) && schedule.excludedDates.includes(date);
}

export function occurrenceOn(schedule: Schedule, date: CivilDate): Certainty | null {
  // Per-venue cancellations only; there is deliberately no global holiday rule.
  if (isExcludedDate(schedule, date)) return null;
  const days = schedule.daysOfWeek ?? [];
  if (!days.includes(dayOfWeek(date))) return null;
  if (schedule.frequency === "weekly") return "confirmed";
  if (schedule.frequency === "monthly" && schedule.weekOfMonth && schedule.weekOfMonth.length > 0) {
    return schedule.weekOfMonth.includes(nthWeekdayOfMonth(date)) ? "confirmed" : null;
  }
  return "possible";
}

/** Parses "9:00 PM" / "9 PM" / "21:00" into minutes after midnight. */
export function parseClock(value: string, fallbackMeridiem?: "AM" | "PM"): number | null {
  const match = value.trim().match(/^(\d{1,2})(?::(\d{2}))?\s*(AM|PM|am|pm)?$/);
  if (!match) return null;
  let hours = Number(match[1]);
  const minutes = Number(match[2] ?? 0);
  const meridiem = (match[3]?.toUpperCase() as "AM" | "PM" | undefined) ?? fallbackMeridiem;
  if (minutes > 59 || hours > 23) return null;
  if (meridiem) {
    if (hours < 1 || hours > 12) return null;
    if (meridiem === "PM" && hours !== 12) hours += 12;
    if (meridiem === "AM" && hours === 12) hours = 0;
  }
  return hours * 60 + minutes;
}

export interface TimeRange {
  start: number | null;
  /** May exceed 1440 when the range runs past midnight. */
  end: number | null;
}

export function parseTimeRange(value: string | null | undefined): TimeRange {
  if (!value) return { start: null, end: null };
  const pieces = value.split(/\s*[–—-]\s*/);
  const endMeridiem = pieces[1]?.trim().match(/(AM|PM)$/i)?.[1]?.toUpperCase() as "AM" | "PM" | undefined;
  const start = parseClock(pieces[0] ?? "", endMeridiem);
  let end = pieces[1] ? parseClock(pieces[1]) : null;
  if (start !== null && end !== null && end <= start) end += 1440;
  return { start, end };
}

export function formatMinutes(minutes: number): string {
  const m = ((minutes % 1440) + 1440) % 1440;
  const h24 = Math.floor(m / 60);
  const mm = String(m % 60).padStart(2, "0");
  const meridiem = h24 >= 12 ? "PM" : "AM";
  const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
  return `${h12}:${mm} ${meridiem}`;
}

/** "21:30" (from <input type="time">) → "9:30 PM". */
export function formatHHMM(value: string): string | null {
  const minutes = parseClock(value);
  return minutes === null ? null : formatMinutes(minutes);
}

const WEEKDAY_WORDS: RegExp[] = [
  /\b(sun|sunday)s?\b/i,
  /\b(mon|monday)s?\b/i,
  /\b(tue|tues|tuesday)s?\b/i,
  /\b(wed|weds|wednesday)s?\b/i,
  /\b(thu|thur|thurs|thursday)s?\b/i,
  /\b(fri|friday)s?\b/i,
  /\b(sat|saturday)s?\b/i,
];

/**
 * Multi-day socialTime strings list one segment per day, e.g.
 * "Tuesday until midnight; Friday 9:00 PM – 2:00 AM". Pick the segment naming the
 * occurrence's weekday; otherwise a segment that names no weekday (the default);
 * otherwise the whole string.
 */
export function socialTimeForDay(socialTime: string | null | undefined, dow: number | null): string | null | undefined {
  if (!socialTime || dow === null || !socialTime.includes(";")) return socialTime;
  const segments = socialTime.split(";").map((part) => part.trim()).filter(Boolean);
  if (segments.length < 2) return socialTime;
  const named = segments.find((seg) => WEEKDAY_WORDS[dow]?.test(seg));
  if (named) return named;
  const generic = segments.find((seg) => !WEEKDAY_WORDS.some((re) => re.test(seg)));
  return generic ?? socialTime;
}

const LEADING_WEEKDAY =
  /^\s*(?:(?:sun|mon|tue|tues|wed|weds|thu|thur|thurs|fri|sat)(?:day|sday|nesday|rsday|urday)?s?)\b[:,]?\s*/i;
const UNTIL_MIDNIGHT = /\b(until|till|til|to)\s+midnight\b/i;
const EARLY_MORNING_CUTOFF = 6 * 60;

/**
 * Social time range for a venue, optionally for one occurrence date (so multi-day
 * strings use that weekday's segment). "until midnight" ends at 24:00, and an end
 * before 6:00 AM with no explicit morning start is the next day's early morning.
 */
export function socialRange(venue: Pick<VenueRecord, "schedule">, date?: CivilDate | null): TimeRange {
  const segment = socialTimeForDay(venue.schedule.socialTime, date ? dayOfWeek(date) : null);
  // Drop a leading weekday label ("Friday 9:00 PM – 2:00 AM") so the start clock parses.
  const text = segment?.replace(LEADING_WEEKDAY, "");
  const parsed = parseTimeRange(text);
  const start = parsed.start;
  let end = parsed.end;
  if (end === null && text && UNTIL_MIDNIGHT.test(text)) end = 1440;
  if (end !== null && end < EARLY_MORNING_CUTOFF && (start === null || start >= EARLY_MORNING_CUTOFF)) {
    end += 1440;
  }
  return { start, end };
}

/** Headline start time for a dance night (the social start). */
export function startTimeLabel(venue: Pick<VenueRecord, "schedule">, date?: CivilDate | null): string | null {
  const { start } = socialRange(venue, date);
  if (start !== null) return formatMinutes(start);
  const raw = socialTimeForDay(venue.schedule.socialTime, date ? dayOfWeek(date) : null)?.trim();
  return raw ? raw.replace(/\s*\(.*\)\s*$/, "") : null;
}

export function lessonStartLabel(venue: Pick<VenueRecord, "schedule">): string | null {
  const { start } = parseTimeRange(venue.schedule.lessonTime);
  return start === null ? null : formatMinutes(start);
}

/** True when today's occurrence has already wrapped up. */
export function hasEnded(
  venue: Pick<VenueRecord, "schedule"> & { state?: string | null },
  date: CivilDate,
  clock: CentralNow,
): boolean {
  const now = nowForVenue(venue, clock);
  if (date < now.date) return true;
  if (date > now.date) return false;
  const { end } = socialRange(venue, date);
  if (end === null || end > 1440) return false;
  return now.minutes >= end;
}

export function occurrencesBetween(
  venue: Pick<VenueRecord, "schedule"> & { state?: string | null },
  from: CivilDate,
  to: CivilDate,
  clock: CentralNow,
  limit = Infinity,
): Occurrence[] {
  const now = nowForVenue(venue, clock);
  const out: Occurrence[] = [];
  let date = from < now.date ? now.date : from;
  while (date <= to && out.length < limit) {
    const certainty = occurrenceOn(venue.schedule, date);
    if (certainty && !hasEnded(venue, date, now)) out.push({ date, certainty });
    date = addDays(date, 1);
  }
  return out;
}

/** First dance within [from, to], preferring a confirmed date over a possible one. */
export function matchInRange(
  venue: Pick<VenueRecord, "schedule">,
  from: CivilDate,
  to: CivilDate,
  now: CentralNow,
): Occurrence | null {
  const all = occurrencesBetween(venue, from, to, now);
  return all.find((o) => o.certainty === "confirmed") ?? all[0] ?? null;
}

export function upcomingOccurrences(
  venue: Pick<VenueRecord, "schedule"> & { state?: string | null },
  clock: CentralNow,
  count = 4,
  horizonDays = 190,
): Occurrence[] {
  // Start from today in the venue's own state time zone.
  const now = nowForVenue(venue, clock);
  return occurrencesBetween(venue, now.date, addDays(now.date, horizonDays), now, count);
}

export function nextOccurrence(
  venue: Pick<VenueRecord, "schedule"> & { state?: string | null },
  clock: CentralNow,
): Occurrence | null {
  // Start from today in the venue's own state time zone (the passed clock may be Central/display time).
  const now = nowForVenue(venue, clock);
  return matchInRange(venue, now.date, addDays(now.date, 62), now);
}

export interface DateRange {
  from: CivilDate;
  to: CivilDate;
}

/** Fri–Sun. On Friday–Sunday this is the remainder of the current weekend. */
export function weekendRange(now: CentralNow): DateRange {
  const dow = dayOfWeek(now.date);
  if (dow === 5 || dow === 6 || dow === 0) {
    return { from: now.date, to: addDays(now.date, dow === 0 ? 0 : 7 - dow) };
  }
  const from = addDays(now.date, 5 - dow);
  return { from, to: addDays(from, 2) };
}

const shortDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "short",
  month: "short",
  day: "numeric",
});
const longDate = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  weekday: "long",
  month: "long",
  day: "numeric",
});
const monthDay = new Intl.DateTimeFormat("en-US", { timeZone: "UTC", month: "short", day: "numeric" });

/** "Thu Dec 24" */
export function formatShortDate(date: CivilDate): string {
  return shortDate.format(civilToUTC(date)).replace(",", "");
}

export function formatLongDate(date: CivilDate): string {
  return longDate.format(civilToUTC(date));
}

export function formatMonthDay(date: CivilDate): string {
  return monthDay.format(civilToUTC(date));
}

export function formatRange(range: DateRange): string {
  if (range.from === range.to) return formatShortDate(range.from);
  return `${formatShortDate(range.from)} – ${formatShortDate(range.to)}`;
}

/** "Tonight", "Today", "Tomorrow" or "Thu Dec 24". */
export function relativeDayLabel(date: CivilDate, now: CentralNow, startMinutes: number | null): string {
  if (date === now.date) return startMinutes !== null && startMinutes < 17 * 60 ? "Today" : "Tonight";
  if (date === addDays(now.date, 1)) return "Tomorrow";
  return formatShortDate(date);
}

/** "Tonight · 9:00 PM" or "Thu Dec 24 · 9:00 PM". */
export function occurrenceLabel(
  venue: Pick<VenueRecord, "schedule"> & { state?: string | null },
  date: CivilDate,
  clock: CentralNow,
): string {
  const now = nowForVenue(venue, clock);
  const day = relativeDayLabel(date, now, socialRange(venue, date).start);
  const time = startTimeLabel(venue, date);
  return time ? `${day} · ${time}` : day;
}

/** Dates many organizers skip or reschedule. */
export function holidayName(date: CivilDate): string | null {
  const [, m, d] = date.split("-").map(Number);
  if (m === 12 && d === 24) return "Christmas Eve";
  if (m === 12 && d === 25) return "Christmas Day";
  if (m === 12 && d === 31) return "New Year's Eve";
  if (m === 1 && d === 1) return "New Year's Day";
  if (m === 7 && d === 4) return "Independence Day";
  if (m === 11 && dayOfWeek(date) === 4 && nthWeekdayOfMonth(date) === 4) return "Thanksgiving";
  return null;
}

export function isSemesterBased(venue: Pick<VenueRecord, "schedule">): boolean {
  return /semesters?|school session|academic year|quarters?|school year|school term/i.test(`${venue.schedule.scheduleSummary} ${venue.schedule.socialTime ?? ""}`);
}

export function isIrregular(venue: Pick<VenueRecord, "schedule">): boolean {
  const s = venue.schedule;
  return s.frequency !== "weekly" && !(s.frequency === "monthly" && s.weekOfMonth && s.weekOfMonth.length > 0);
}

function joinWords(words: string[]): string {
  if (words.length <= 1) return words.join("");
  if (words.length === 2) return `${words[0]} & ${words[1]}`;
  return `${words.slice(0, -1).join(", ")} & ${words[words.length - 1]}`;
}

/** Human summary for community-submitted schedules, matching the seed data's style. */
export function buildScheduleSummary(input: {
  frequency: string;
  daysOfWeek: number[];
  weekOfMonth?: number[];
  lessonTime: string | null;
  socialTime: string | null;
}): string {
  const days = [...input.daysOfWeek].sort((a, b) => a - b);
  let when: string;
  if (input.frequency === "weekly") {
    when = days.length === 1 ? `Every ${WEEKDAY_LONG[days[0]]}` : joinWords(days.map((d) => WEEKDAY_SHORT[d]));
  } else if (input.frequency === "monthly" && input.weekOfMonth?.length) {
    const weeks = [...input.weekOfMonth].sort((a, b) => a - b).map((w) => ORDINALS[w]);
    when = `${joinWords(weeks)} ${joinWords(days.map((d) => WEEKDAY_LONG[d]))} of each month`;
  } else if (input.frequency === "monthly") {
    when = `Monthly on ${joinWords(days.map((d) => `${WEEKDAY_LONG[d]}s`))}`;
  } else {
    when = `Select ${joinWords(days.map((d) => WEEKDAY_LONG[d]))} dates`;
  }
  const parts = [when];
  const lesson = parseTimeRange(input.lessonTime);
  if (lesson.start !== null) parts.push(`Lesson ${formatMinutes(lesson.start)}`);
  if (input.socialTime) parts.push(`Social ${input.socialTime.replace(/\s*–\s*/, "–")}`);
  return parts.join(" · ");
}
