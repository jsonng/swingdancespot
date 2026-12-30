import type { SpecialEvent } from "./types";

/** Separate opening and closing times for multi-day events whose times are not daily hours. */
export function multiDayEventTimeLabel(e: SpecialEvent): string | null {
  if (!e.timesSpanEvent || !e.startTime || !e.endTime || !e.endDate || e.endDate <= e.date) return null;
  const day = new Date(e.endDate + "T00:00:00Z").toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
  const zone = e.timezone
    ? new Intl.DateTimeFormat("en-US", { timeZone: e.timezone, timeZoneName: "short" })
        .formatToParts(new Date(e.date + "T18:00:00Z"))
        .find((p) => p.type === "timeZoneName")?.value
    : undefined;
  const suffix = zone ? " " + zone : "";
  return "Starts " + e.startTime + suffix + " · Ends " + e.endTime + suffix + " on " + day;
}
