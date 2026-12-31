import type { SpecialEvent } from "../shared/types";
import { getStateTimeZone } from "../shared/states";
import { cityTimeZone, eventStatus } from "./event-ld";

const ORIGIN = "https://swingdancespot.com";

export function eventPageUrl(e: Pick<SpecialEvent, "id">): string {
  return ORIGIN + "/events/" + encodeURIComponent(e.id);
}

/** URL used by the Share button. Swap in the short /e/<slug> link here later. */
export function eventShareUrl(e: Pick<SpecialEvent, "id">): string {
  return eventPageUrl(e);
}

function validDate(date: string | null | undefined): date is string {
  if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = new Date(date + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

function addDays(date: string, days: number): string {
  const d = new Date(date + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

function validZone(tz: string | null | undefined): tz is string {
  if (!tz) return false;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function eventTimeZone(e: Pick<SpecialEvent, "timezone" | "state" | "city">): string {
  if (validZone(e.timezone)) return e.timezone;
  const state = (e.state || "TX").toUpperCase();
  return cityTimeZone(state, e.city, getStateTimeZone(state));
}

export function localToday(tz: string, now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit",
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value ?? "";
  return get("year") + "-" + get("month") + "-" + get("day");
}

function parseClock(value: string | null | undefined): number | null {
  if (!value) return null;
  const s = value.trim().replace(/\s*\((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\)\s*$/i, "");
  if (/^midnight$/i.test(s)) return 0;
  if (/^noon$/i.test(s)) return 720;
  let m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (m) {
    const h = Number(m[1]), min = Number(m[2]);
    return h < 24 && min < 60 ? h * 60 + min : null;
  }
  m = /^(\d{1,2})(?::(\d{2}))?\s*([ap])\.?m\.?$/i.exec(s);
  if (!m) return null;
  const h = Number(m[1]), min = Number(m[2] ?? 0);
  if (h < 1 || h > 12 || min > 59) return null;
  return ((h % 12) + (m[3].toLowerCase() === "p" ? 12 : 0)) * 60 + min;
}

function offsetMs(instant: number, tz: string): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", second: "2-digit",
  }).formatToParts(new Date(instant));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value);
  const local = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  return local - Math.floor(instant / 1000) * 1000;
}

function toUtc(date: string, minutes: number, tz: string): number {
  const [y, m, d] = date.split("-").map(Number);
  const local = Date.UTC(y, m - 1, d, Math.floor(minutes / 60), minutes % 60);
  const first = local - offsetMs(local, tz);
  const second = local - offsetMs(first, tz);
  if (second === first) return first;
  // Prefer the earlier occurrence during the repeated hour when daylight saving ends.
  if (local - offsetMs(second, tz) === second) return Math.min(first, second);
  return second;
}

function utcStamp(ms: number): string {
  return new Date(ms).toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

export interface CalendarData {
  allDay: boolean;
  start: string;
  end: string;
  timeZone: string;
  details: string;
  location: string;
}

export function eventCalendar(e: SpecialEvent): CalendarData | null {
  if (!validDate(e.date)) return null;
  const timeZone = eventTimeZone(e);
  const lastDay = validDate(e.endDate) && e.endDate > e.date ? e.endDate : e.date;
  const multiDay = lastDay > e.date;
  let start = parseClock(e.startTime);
  let rangeEnd: number | null = null;
  if (start === null && e.startTime) {
    const raw = e.startTime.trim();
    const weekday = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\s+(.+)$/i.exec(raw);
    const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(e.date + "T00:00:00Z").getUTCDay()];
    let text = raw;
    if (weekday && weekday[1].toLowerCase() === day.toLowerCase()) text = weekday[2];
    const range = /^(.+?)\s*[–—]\s*(.+)$/.exec(text);
    start = parseClock(range ? range[1] : text);
    if (range) rangeEnd = parseClock(range[2]);
  }
  const end = parseClock(e.endTime) ?? rangeEnd;

  const description = (e.description || "").trim();
  const shortDescription = description.length > 600 ? description.slice(0, 597).trimEnd() + "..." : description;
  const details = [shortDescription, "Event details: " + eventPageUrl(e)].filter(Boolean).join("\n\n");
  const address = (e.address || "").trim();
  const venue = (e.venueName || "").trim();
  const locationParts = [
    venue && !address.toLowerCase().includes(venue.toLowerCase()) ? venue : "",
    address,
    !address.toLowerCase().includes((e.city || "").toLowerCase()) ? [e.city, e.state].filter(Boolean).join(", ") : "",
  ];
  const location = locationParts.filter(Boolean).join(", ");

  if (start === null) {
    return {
      allDay: true,
      start: e.date.replace(/-/g, ""),
      end: addDays(lastDay, 1).replace(/-/g, ""),
      timeZone, details, location,
    };
  }

  const startMs = toUtc(e.date, start, timeZone);
  let endMs: number;
  if (end !== null) {
    const endDay = !multiDay && end < start ? addDays(e.date, 1) : lastDay;
    endMs = toUtc(endDay, end, timeZone);
  } else {
    // Multi-day events without an end time keep covering every day, ending three hours
    // after the opening clock time on the final day.
    endMs = (multiDay ? toUtc(lastDay, start, timeZone) : startMs) + 3 * 3600_000;
  }
  if (endMs <= startMs) endMs = startMs + 3 * 3600_000;

  return { allDay: false, start: utcStamp(startMs), end: utcStamp(endMs), timeZone, details, location };
}

export function googleCalendarUrl(e: SpecialEvent): string | null {
  const c = eventCalendar(e);
  if (!c) return null;
  const params = new URLSearchParams({
    action: "TEMPLATE",
    text: e.title,
    dates: c.start + "/" + c.end,
    details: c.details,
    location: c.location,
  });
  if (!c.allDay) params.set("ctz", c.timeZone);
  return "https://calendar.google.com/calendar/render?" + params.toString();
}

function icsText(value: string): string {
  return value
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function foldLine(line: string): string {
  const encoder = new TextEncoder();
  let out = "", current = "", bytes = 0;
  for (const ch of line) {
    const size = encoder.encode(ch).length;
    if (bytes + size > 75) {
      out += current + "\r\n";
      current = " ";
      bytes = 1;
    }
    current += ch;
    bytes += size;
  }
  return out + current;
}

export function eventIcs(e: SpecialEvent, now: Date = new Date()): string | null {
  const c = eventCalendar(e);
  if (!c) return null;
  const cancelled = eventStatus(e, e.title) === "https://schema.org/EventCancelled";
  const dateParam = c.allDay ? ";VALUE=DATE" : "";
  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//SwingDanceSpot//Events//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    "BEGIN:VEVENT",
    "UID:" + e.id.replace(/[^a-zA-Z0-9._-]/g, "") + "@swingdancespot.com",
    "DTSTAMP:" + utcStamp(now.getTime()),
    "DTSTART" + dateParam + ":" + c.start,
    "DTEND" + dateParam + ":" + c.end,
    "SUMMARY:" + icsText(e.title),
    "DESCRIPTION:" + icsText(c.details),
    "LOCATION:" + icsText(c.location),
    "URL:" + eventPageUrl(e),
    ...(cancelled ? ["STATUS:CANCELLED"] : []),
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].map(foldLine).join("\r\n");
}
