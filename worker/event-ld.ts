/** Shared helpers for Event JSON-LD. Only values supported by stored data are emitted. */
import type { Band } from "../shared/types";

export const DEFAULT_EVENT_IMAGE = "https://swingdancespot.com/icon-512.png";

type Ld = Record<string, unknown>;

export const LD_MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

export function ldHref(url: unknown): string | null {
  if (typeof url !== "string" || !url.trim()) return null;
  try {
    const parsed = new URL(url);
    return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

export function eventImage(record: object): string[] {
  const data = record as Record<string, unknown>;
  for (const key of ["image", "imageUrl", "images"]) {
    const value = data[key];
    const values = Array.isArray(value) ? value : [value];
    const urls: string[] = [];
    for (const item of values) {
      const raw = item && typeof item === "object" ? (item as Ld).url ?? (item as Ld).contentUrl : item;
      if (typeof raw !== "string" || !raw.trim()) continue;
      const s = raw.trim();
      const url = s.startsWith("/") && !s.startsWith("//")
        ? ldHref(new URL(s, "https://swingdancespot.com").toString())
        : ldHref(s);
      if (url) urls.push(url);
    }
    if (urls.length) return urls;
  }
  return [DEFAULT_EVENT_IMAGE];
}

export function extraString(record: object, key: string): string | null {
  const value = (record as Record<string, unknown>)[key];
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function eventStatus(record: object, title?: string | null): string {
  const data = record as Record<string, unknown>;
  const values = [data.status, data.eventStatus, ...(Array.isArray(data.tags) ? data.tags : [])]
    .filter((v): v is string => typeof v === "string")
    .map((v) => v.trim().toLowerCase().replace("https://schema.org/", ""));
  const t = title ?? "";
  if (values.some((v) => ["cancelled", "canceled", "eventcancelled"].includes(v)) || /^cancell?ed\s*[:–—-]|\(cancell?ed\)/i.test(t))
    return "https://schema.org/EventCancelled";
  if (values.some((v) => ["postponed", "eventpostponed"].includes(v)) || /^postponed\s*[:–—-]|\(postponed\)/i.test(t))
    return "https://schema.org/EventPostponed";
  if (values.some((v) => ["rescheduled", "eventrescheduled"].includes(v)))
    return "https://schema.org/EventRescheduled";
  return "https://schema.org/EventScheduled";
}

export function postalAddress(address: string | null | undefined, city: string, state: string): Ld {
  const street = address?.trim();
  // Only take a ZIP code that follows a state abbreviation, avoiding street numbers.
  const zip = street ? /\b[A-Z]{2}\s+(\d{5})(?:-\d{4})?(?!\d)/.exec(street)?.[1] : undefined;
  return {
    "@type": "PostalAddress",
    ...(street ? { streetAddress: street } : {}),
    ...(city ? { addressLocality: city } : {}),
    ...(state ? { addressRegion: state } : {}),
    addressCountry: "US",
    ...(zip ? { postalCode: zip } : {}),
  };
}

/** Exceptions in states that span more than one time zone. */
export function cityTimeZone(state: string, city: string, fallback: string): string {
  const c = (city || "").trim().toLowerCase();
  if (state === "TX" && c === "el paso") return "America/Denver";
  if (state === "TN" && ["knoxville", "chattanooga", "johnson city", "kingsport", "bristol"].includes(c)) return "America/New_York";
  if (state === "ID" && ["coeur d'alene", "sandpoint", "moscow", "lewiston", "post falls"].includes(c)) return "America/Los_Angeles";
  if (state === "FL" && ["pensacola", "panama city", "destin", "fort walton beach"].includes(c)) return "America/Chicago";
  if (state === "KY" && ["paducah", "bowling green", "owensboro"].includes(c)) return "America/Chicago";
  return fallback;
}

export function splitOutsideParens(text: string, separators: RegExp): string[] {
  const parts: string[] = [];
  let depth = 0;
  let current = "";
  for (const ch of text) {
    if (ch === "(") depth++;
    if (ch === ")") depth = Math.max(0, depth - 1);
    if (depth === 0 && separators.test(ch)) {
      parts.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  parts.push(current.trim());
  return parts.filter(Boolean);
}

const DATE_MONTH = "(?:Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)";
const B = String.fromCharCode(92);

/** Whether a promotional price has passed its stated deadline. */
function expiredPrice(rawSegment: string, eventDate: string | null, now: Date): boolean {
  // Keep a parenthetical deadline for the main price, but ignore separate
  // discounted prices and RSVP deadlines written in parentheses.
  const segment = rawSegment.replace(/[(]([^)]*)[)]/g, (_, inner: string) =>
    inner.includes("$") || /RSVP/i.test(inner) ? " " : " " + inner + " ",
  );
  if (/ended|expired/i.test(segment)) return true;
  const pattern = B + "b(through|until|by|before)" + B + "s+(" + DATE_MONTH + ")" + B + ".?" + B + "s+(" + B + "d{1,2})(?:,?" + B + "s+(" + B + "d{4}))?";
  const m = new RegExp(pattern, "i").exec(segment);
  if (!m) return false;
  const month = LD_MONTHS[m[2].slice(0, 3).toLowerCase()];
  const day = Number(m[3]);
  let year = m[4] ? Number(m[4]) : eventDate ? Number(eventDate.slice(0, 4)) : now.getUTCFullYear();
  if (!m[4] && eventDate && month - Number(eventDate.slice(5, 7)) > 6) year--;
  if (!m[4] && !eventDate && now.getUTCMonth() >= 9 && month <= 3) year++;
  const deadline = year + "-" + String(month).padStart(2, "0") + "-" + String(day).padStart(2, "0");
  const today = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(now);
  return m[1].toLowerCase() === "before" ? today >= deadline : today > deadline;
}

/**
 * A real admission price from cover text. Uses the first standard listed price,
 * skipping recorded expired promotions. Unknown, approximate and historical
 * amounts, and suggested donations, are omitted.
 */
export function admissionPrice(coverText: string | null | undefined, eventDate: string | null, now: Date = new Date()): string | null {
  const cover = (coverText ?? "").trim();
  if (!cover) return null;
  if (/^(?:tba|tbd|unknown|not listed|not published|varies|see )\b/i.test(cover)) return null;
  if (/\b\d{4}\s+edition\b|\([^)]*\b\d{4}\s+listing\s*\)/i.test(cover)) return null;

  if (/^(?:free|free entry|free admission|free general admission|free with reservation|no cover)(?:\s*\/\s*no cover)?(?:\s*\([^$]*\))?[.]?$/i.test(cover)) return "0";

  if (/suggested|sliding scale|pay[- ]what[- ]you[- ]can/i.test(cover) && !/at the door\s+[$]/i.test(cover)) return null;

  // Prices tied to specific dates: use only the price for this occurrence.
  const dateSpecific = new RegExp(B + "((" + DATE_MONTH + ")" + B + ".?" + B + "s+(" + B + "d{1,2}),?" + B + "s+(" + B + "d{4})" + B + ")", "i");
  const dated = splitOutsideParens(cover, /\//);
  if (dated.length > 1 && dated.every((p) => dateSpecific.test(p))) {
    const match = dated.find((p) => {
      const m = dateSpecific.exec(p)!;
      const d = m[3] + "-" + String(LD_MONTHS[m[1].slice(0, 3).toLowerCase()]).padStart(2, "0") + "-" + m[2].padStart(2, "0");
      return d === eventDate;
    });
    return match ? admissionPrice(match.replace(dateSpecific, ""), eventDate, now) : null;
  }

  const candidates: { price: string; restricted: boolean }[] = [];
  for (const rawSegment of splitOutsideParens(cover, /[;/·,]/)) {
    for (const segment of rawSegment.split(/\s+or\s+/i)) {
      const priceMatch = /[$](\d{1,3}(?:,\d{3})+|\d+)(?:[.](\d{1,2}))?/.exec(segment);
      if (!priceMatch) continue;
      const before = segment.slice(0, priceMatch.index);
      if (/(?:~|≈|\babout|\bapproximately|\bup to)\s*$/i.test(before)) continue;
      if (expiredPrice(segment, eventDate, now)) continue;
      const price = priceMatch[1].replace(/,/g, "") + (priceMatch[2] ? "." + priceMatch[2] : "");
      const restricted = /\b(?:students?|seniors?|child(?:ren)?|youth|kids?)\b|\bunder\s+\d+|(?<!non-)\bmembers?\b|\btables? of\b|\bbooths?\b/i.test(segment);
      candidates.push({ price, restricted });
    }
  }
  return (candidates.find((c) => !c.restricted) ?? candidates[0])?.price ?? null;
}

export function eventOffer(opts: {
  record: object;
  cover: string | null | undefined;
  url: string;
  date: string | null;
  past?: boolean;
  description?: string | null;
  now?: Date;
}): Ld {
  const price = admissionPrice(opts.cover, opts.date, opts.now);
  const cover = opts.cover ?? "";
  const desc = opts.description ?? "";
  const limitedAvailability = /\blimited\b.*\b(?:entry|tickets|availability)\b/i.test(cover);
  const soldOut =
    !limitedAvailability &&
    (/\bsold[\s-]*out\b/i.test(cover) ||
      /\b(?:listed as sold[\s-]*out|lists the date as sold[\s-]*out|is sold[\s-]*out)\b/i.test(desc));
  const status = eventStatus(opts.record);
  let availability = "https://schema.org/InStock";
  if (soldOut) availability = "https://schema.org/SoldOut";
  else if (opts.past || status === "https://schema.org/EventCancelled") availability = "https://schema.org/Discontinued";
  else if (limitedAvailability) availability = "https://schema.org/LimitedAvailability";

  const notOnSale = /^(?:tickets available|tickets go on sale|tickets on sale)\b/i.test(cover.trim());
  const validFrom = extraString(opts.record, "ticketsValidFrom") || extraString(opts.record, "validFrom");
  const valid = validFrom && /^\d{4}-\d{2}-\d{2}(?:T.*)?$/.test(validFrom) ? validFrom : null;
  return {
    "@type": "Offer",
    url: opts.url,
    ...(notOnSale ? {} : { availability }),
    ...(price !== null ? { price, priceCurrency: "USD" } : {}),
    ...(price !== null && cover.trim() ? { description: cover.trim() } : {}),
    ...(valid ? { validFrom: valid } : {}),
  };
}

function normalized(name: string): string {
  return name.trim().toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, " ");
}

export function bandUrl(band: Pick<Band, "website" | "instagram">): string | null {
  return ldHref(band.website) || ldHref(band.instagram);
}

export function eventPerformers(liveBand: string | null | undefined, bands: Band[] = []): Ld[] {
  const raw = (liveBand ?? "").trim();
  if (!raw) return [];
  const names: string[] = [];
  for (const part of splitOutsideParens(raw, /;/)) {
    // A named band embedded in a scheduling note.
    const embedded = /\(([^()]+?)\s+on the schedule\)/i.exec(part);
    if (embedded) {
      names.push(embedded[1].trim());
      continue;
    }
    if (/^(?:live\b|dj\b|djs\b|tba\b|tbd\b|to be announced\b|unknown\b|band tba\b|none\b)/i.test(part)) continue;
    const cleaned = part
      .replace(/\s*\((?:(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\b[^)]*|swing standards[^)]*|feat[.]\s[^)]*)\)\s*$/i, "")
      .trim();
    if (cleaned) names.push(cleaned);
  }
  return [...new Set(names)].map((name) => {
    const band = bands.find((b) => normalized(b.name) === normalized(name));
    const url = band ? bandUrl(band) : null;
    return { "@type": "MusicGroup", name, ...(url ? { url } : {}) };
  });
}
