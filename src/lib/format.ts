import { civilToUTC } from "../../shared/schedule";

const verifiedFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "UTC",
  month: "short",
  day: "numeric",
  year: "numeric",
});

const stampFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  month: "short",
  day: "numeric",
  hour: "numeric",
  minute: "2-digit",
});

export function formatVerified(date: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? verifiedFormat.format(civilToUTC(date)) : date;
}

export function formatStamp(iso: string): string {
  return stampFormat.format(new Date(iso));
}

export function timeAgo(iso: string, now: number = Date.now()): string {
  const seconds = Math.max(0, Math.round((now - Date.parse(iso)) / 1000));
  if (seconds < 45) return "just now";
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  const days = Math.round(hours / 24);
  if (days < 7) return `${days} day${days === 1 ? "" : "s"} ago`;
  return formatStamp(iso).replace(/,? \d{1,2}:\d{2}.*$/, "");
}

export function plural(count: number, one: string, many = `${one}s`): string {
  return `${count} ${count === 1 ? one : many}`;
}

export function hostname(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
}

/** Highest-voted option, ties broken by option order. */
export function topVote(votes: Record<string, number>, order: readonly string[]): { value: string; count: number } | null {
  let best: { value: string; count: number } | null = null;
  for (const value of order) {
    const count = votes[value] ?? 0;
    if (count > 0 && (!best || count > best.count)) best = { value, count };
  }
  return best;
}

export function totalVotes(votes: Record<string, number>): number {
  return Object.values(votes).reduce((a, b) => a + b, 0);
}
