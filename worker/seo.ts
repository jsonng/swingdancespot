import { renderEventActions, renderEventActionsScript, renderNearbyEvents } from "./event-enhancements";
import { multiDayEventTimeLabel } from "../shared/special-event-time";
/**
 * Server-rendered SEO pages, Schema.org JSON-LD structured data, sitemap.xml,
 * and robots.txt for SwingDanceSpot (https://swingdancespot.com).
 */
import { slugify } from "../shared/slug";
import { activeNotice } from "../shared/notice";
import { US_STATES, getStateTimeZone, stateName } from "../shared/states";
import { occurrenceOn, zonedNow } from "../shared/schedule";
import {
  DEFAULT_EVENT_IMAGE, bandUrl, cityTimeZone, eventImage, eventOffer,
  eventPerformers, eventStatus, postalAddress,
} from "./event-ld";
import { STATEWIDE_STATES } from "../shared/stats";
import type { Band, BandGig, SpecialEvent, Venue } from "../shared/types";

export const SITE_ORIGIN = "https://swingdancespot.com";

export { slugify };

export function stateSlugFromCode(code: string): string {
  return slugify(stateName(code.toUpperCase()));
}

const SLUG_TO_STATE_CODE = new Map<string, string>(
  Object.entries(US_STATES).map(([code, name]) => [slugify(name), code]),
);

export function stateCodeFromSlug(slug: string): string | null {
  return SLUG_TO_STATE_CODE.get(slug.toLowerCase()) ?? null;
}

export function citySlug(city: string, stateCode: string): string {
  return `${slugify(city)}-${stateCode.toLowerCase()}`;
}

export function stateCodeFromCitySlug(slug: string): string | null {
  const match = slug.toLowerCase().match(/-([a-z]{2})$/);
  if (!match) return null;
  const code = match[1].toUpperCase();
  return Object.prototype.hasOwnProperty.call(US_STATES, code) ? code : null;
}

function escapeHtml(value: string | null | undefined): string {
  if (!value) return "";
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function safeJsonLd(data: unknown): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/>/g, "\\u003e").replace(/&/g, "\\u0026");
}

function safeHref(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const parsed = new URL(url);
    if (parsed.protocol === "http:" || parsed.protocol === "https:") return parsed.toString();
    return null;
  } catch {
    return null;
  }
}

export interface CitySummary {
  city: string;
  state: string;
  slug: string;
  metro: string;
  venues: Venue[];
}

export interface StateSummary {
  code: string;
  name: string;
  slug: string;
  statewide: boolean;
  venues: Venue[];
  bands: Band[];
  gigCount: number;
  cities: CitySummary[];
}

export function groupDirectory(venues: Venue[], bands: Band[]): {
  states: StateSummary[];
  cities: CitySummary[];
  stateMap: Map<string, StateSummary>;
  cityMap: Map<string, CitySummary>;
} {
  const venuesByState = new Map<string, Venue[]>();
  const bandsByState = new Map<string, Band[]>();

  for (const v of venues) {
    const code = (v.state || "TX").toUpperCase();
    const list = venuesByState.get(code) ?? [];
    list.push(v);
    venuesByState.set(code, list);
  }

  for (const b of bands) {
    const code = (b.state || "TX").toUpperCase();
    const list = bandsByState.get(code) ?? [];
    list.push(b);
    bandsByState.set(code, list);
  }

  const states: StateSummary[] = [];
  const allCities: CitySummary[] = [];
  const stateMap = new Map<string, StateSummary>();
  const cityMap = new Map<string, CitySummary>();

  for (const [code, stateVenues] of venuesByState.entries()) {
    const name = stateName(code);
    const slug = stateSlugFromCode(code);
    const stateBands = bandsByState.get(code) ?? [];
    const gigCount = stateBands.reduce((acc, b) => acc + b.gigs.length, 0);

    const byCitySlug = new Map<string, CitySummary>();
    for (const v of stateVenues) {
      const cSlug = citySlug(v.city, code);
      const existing = byCitySlug.get(cSlug);
      if (existing) {
        existing.venues.push(v);
      } else {
        byCitySlug.set(cSlug, {
          city: v.city,
          state: code,
          slug: cSlug,
          metro: v.metro || v.city,
          venues: [v],
        });
      }
    }

    const cities = [...byCitySlug.values()].sort(
      (a, b) => b.venues.length - a.venues.length || a.city.localeCompare(b.city),
    );

    const summary: StateSummary = {
      code,
      name,
      slug,
      statewide: STATEWIDE_STATES.has(code),
      venues: [...stateVenues].sort((a, b) => a.city.localeCompare(b.city) || a.name.localeCompare(b.name)),
      bands: stateBands,
      gigCount,
      cities,
    };

    states.push(summary);
    stateMap.set(code, summary);
    for (const c of cities) {
      allCities.push(c);
      cityMap.set(c.slug, c);
    }
  }

  states.sort((a, b) => b.venues.length - a.venues.length || a.name.localeCompare(b.name));
  allCities.sort((a, b) => b.venues.length - a.venues.length || a.slug.localeCompare(b.slug));

  return { states, cities: allCities, stateMap, cityMap };
}

const SHARED_CSS = `
:root {
  --bg: #FAF6EF;
  --surface: #FFFFFF;
  --surface-warm: #F4EDE1;
  --ink: #1E1A16;
  --muted: #5C5349;
  --border: #E5DAC9;
  --accent: #B93815;
  --accent-dark: #922B10;
  --accent-soft: #FDF0EB;
  --badge-green-bg: #E7F4EC;
  --badge-green-ink: #1A6338;
  --badge-gold-bg: #FBEFD1;
  --badge-gold-ink: #7A4F01;
  --badge-gold-border: #E5C16C;
}
.badge-event {
  background: var(--badge-gold-bg) !important;
  color: var(--badge-gold-ink) !important;
  border: 1px solid var(--badge-gold-border);
}
.event-date-heading {
  margin: 28px 0 12px;
  padding-bottom: 8px;
  border-bottom: 1px solid var(--border);
  font-family: Georgia, "Fraunces", serif;
  font-size: 1.35rem;
  color: var(--ink);
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
* { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--bg);
  color: var(--ink);
  font-family: -apple-system, BlinkMacSystemFont, "Inter", "Segoe UI", Roboto, sans-serif;
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
.topbar {
  background: var(--surface);
  border-bottom: 1px solid var(--border);
  position: sticky;
  top: 0;
  z-index: 10;
}
.topbar-inner {
  max-width: 1120px;
  margin: 0 auto;
  padding: 14px 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  flex-wrap: wrap;
}
.brand {
  font-family: Georgia, "Fraunces", serif;
  font-size: 1.25rem;
  font-weight: 700;
  color: var(--ink);
  letter-spacing: -0.01em;
}
.brand:hover { text-decoration: none; color: var(--accent); }
.nav { display: flex; flex-wrap: wrap; gap: 8px 18px; align-items: center; font-size: 0.94rem; font-weight: 500; }
.nav a { color: var(--muted); }
.nav a:hover, .nav a[aria-current="page"] { color: var(--ink); text-decoration: none; }
.btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--accent);
  color: #FFFFFF !important;
  padding: 9px 16px;
  border-radius: 999px;
  font-weight: 600;
  font-size: 0.92rem;
  text-decoration: none !important;
  transition: background 0.15s ease;
}
.btn:hover { background: var(--accent-dark); }
.btn-secondary {
  background: var(--surface);
  color: var(--ink) !important;
  border: 1px solid var(--border);
}
.btn-secondary:hover { background: var(--surface-warm); }
.container { max-width: 1120px; margin: 0 auto; padding: 28px 20px 64px; }
.breadcrumb {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  align-items: center;
  font-size: 0.88rem;
  color: var(--muted);
  margin-bottom: 14px;
}
.breadcrumb a { color: var(--muted); }
.breadcrumb a:hover { color: var(--accent); }
h1 {
  font-family: Georgia, "Fraunces", serif;
  font-size: clamp(1.85rem, 4vw, 2.6rem);
  line-height: 1.15;
  margin: 0 0 12px;
  letter-spacing: -0.02em;
}
h2 {
  font-family: Georgia, "Fraunces", serif;
  font-size: 1.45rem;
  margin: 36px 0 14px;
  letter-spacing: -0.01em;
}
.lead { color: var(--muted); font-size: 1.04rem; max-width: 72ch; margin: 0 0 20px; }
.hero-actions { display: flex; flex-wrap: wrap; gap: 10px; margin-bottom: 24px; }
.stats-bar {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
  gap: 12px;
  margin: 20px 0 28px;
}
.stat-card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 12px;
  padding: 14px 16px;
}
.stat-num { font-size: 1.55rem; font-weight: 700; line-height: 1.1; color: var(--ink); }
.stat-label { font-size: 0.84rem; color: var(--muted); margin-top: 4px; }
.chip-list { display: flex; flex-wrap: wrap; gap: 8px; margin: 0 0 24px; padding: 0; list-style: none; }
.chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 999px;
  padding: 6px 13px;
  font-size: 0.88rem;
  color: var(--ink);
}
.chip:hover { border-color: var(--accent); color: var(--accent); text-decoration: none; }
.chip-count { color: var(--muted); font-size: 0.8rem; }
.grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(300px, 1fr));
  gap: 16px;
}
.card {
  background: var(--surface);
  border: 1px solid var(--border);
  border-radius: 14px;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}
.card-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 10px; }
.card-title { font-size: 1.08rem; font-weight: 700; margin: 0; color: var(--ink); }
.card-sub { font-size: 0.88rem; color: var(--muted); margin: 0; }
.badge {
  display: inline-block;
  font-size: 0.74rem;
  font-weight: 600;
  padding: 3px 8px;
  border-radius: 999px;
  background: var(--surface-warm);
  color: var(--muted);
  white-space: nowrap;
}
.badge-statewide { background: var(--badge-green-bg); color: var(--badge-green-ink); }
.badge-style { background: var(--accent-soft); color: var(--accent-dark); }
.tags { display: flex; flex-wrap: wrap; gap: 6px; }
.meta { font-size: 0.88rem; color: var(--muted); margin: 0; }
.meta strong { color: var(--ink); font-weight: 600; }
.card-foot { margin-top: auto; padding-top: 8px; display: flex; flex-wrap: wrap; gap: 12px; font-size: 0.88rem; font-weight: 600; }
.footer {
  border-top: 1px solid var(--border);
  background: var(--surface);
  padding: 24px 20px;
  color: var(--muted);
  font-size: 0.88rem;
}
.footer-inner {
  max-width: 1120px;
  margin: 0 auto;
  display: flex;
  flex-wrap: wrap;
  justify-content: space-between;
  gap: 12px;
}
@media (max-width: 600px) {
  .container { padding: 20px 14px 48px; }
  .grid { grid-template-columns: 1fr; }
}
`;

interface PageShellOptions {
  title: string;
  description: string;
  canonicalPath: string;
  jsonLd: unknown[];
  image?: string;
  currentNav?: "states" | "stats" | "map" | "events";
  body: string;
}

function renderPageShell(opts: PageShellOptions): string {
  const canonical = `${SITE_ORIGIN}${opts.canonicalPath}`;
  const ldScripts = opts.jsonLd
    .map((obj) => `  <script type="application/ld+json">${safeJsonLd(obj)}</script>`)
    .join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover" />
  <meta name="theme-color" content="#FAF6EF" />
  <title>${escapeHtml(opts.title)}</title>
  <meta name="description" content="${escapeHtml(opts.description)}" />
  <link rel="canonical" href="${escapeHtml(canonical)}" />
  <meta property="og:site_name" content="SwingDanceSpot" />
  <meta property="og:type" content="website" />
  <meta property="og:title" content="${escapeHtml(opts.title)}" />
  <meta property="og:description" content="${escapeHtml(opts.description)}" />
  <meta property="og:url" content="${escapeHtml(canonical)}" />
  <meta property="og:image" content="${escapeHtml(opts.image || DEFAULT_EVENT_IMAGE)}" />
  <meta name="twitter:card" content="summary" />
  <meta name="twitter:title" content="${escapeHtml(opts.title)}" />
  <meta name="twitter:description" content="${escapeHtml(opts.description)}" />
  <meta name="twitter:image" content="${escapeHtml(opts.image || DEFAULT_EVENT_IMAGE)}" />
  <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
  <link rel="apple-touch-icon" sizes="180x180" href="/apple-touch-icon.png" />
  <style>${SHARED_CSS}</style>
${ldScripts}
</head>
<body>
  <header class="topbar">
    <div class="topbar-inner">
      <a class="brand" href="/">SwingDanceSpot</a>
      <nav class="nav" aria-label="Primary">
        <a href="/">Interactive Map</a>
        <a href="/events"${opts.currentNav === "events" ? ' aria-current="page"' : ""}>Special Events</a>
        <a href="/states"${opts.currentNav === "states" ? ' aria-current="page"' : ""}>States Directory</a>
        <a href="/stats">Scene Stats</a>
        <a class="btn" href="/">Open Map</a>
      </nav>
    </div>
  </header>
  <main class="container">
${opts.body}
  </main>
  <footer class="footer">
    <div class="footer-inner">
      <span>SwingDanceSpot — Verified swing dancing venues, weekly socials &amp; live bands across the USA.</span>
      <span><a href="/">Map</a> · <a href="/events">Special Events</a> · <a href="/states">States</a> · <a href="/stats">Stats</a> · <a href="/sitemap.xml">Sitemap</a></span> · <a href="https://x.com/SwingDanceSpot" target="_blank" rel="noopener noreferrer" aria-label="SwingDanceSpot on X"><svg viewBox="0 0 24 24" width="13" height="13" fill="currentColor" aria-hidden="true" focusable="false" style="vertical-align:-1px"><path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z"/></svg> @SwingDanceSpot</a>
    </div>
  </footer>
</body>
</html>
`;
}

function renderVenueCard(v: Venue, showCityLink: boolean): string {
  const cSlug = citySlug(v.city, v.state);
  const website = safeHref(v.website);
  const calendar = safeHref(v.calendarUrl);
  const styleBadges = v.styles.map((s) => `<span class="badge badge-style">${escapeHtml(s)}</span>`).join("");
  const musicLabel = v.musicType === "live_band" ? "Live Band" : v.musicType === "both" ? "Live Band & DJ" : "DJ";
  const freqLabel = v.schedule.frequency === "weekly" ? "Weekly" : v.schedule.frequency === "monthly" ? "Monthly" : "Select Dates";

  return `      <article class="card" id="venue-${escapeHtml(v.id)}">
        <div class="card-head">
          <div>
            <h3 class="card-title">${escapeHtml(v.name)}</h3>
            <p class="card-sub">${
              showCityLink
                ? `<a href="/cities/${escapeHtml(cSlug)}">${escapeHtml(v.city)}, ${escapeHtml(v.state)}</a>`
                : `${escapeHtml(v.city)}, ${escapeHtml(v.state)}`
            }${v.organizer && v.organizer !== v.name ? ` · ${escapeHtml(v.organizer)}` : ""}</p>
          </div>
          <span class="badge">${escapeHtml(freqLabel)}</span>
        </div>
        ${activeNotice(v) ? '<p class="venue-notice" role="note" data-testid="venue-notice" style="margin:0;padding:8px 12px;border:1px solid #d6a536;border-radius:10px;background:#fef3c7;color:#7a5410;font-size:.9rem;font-weight:600;">' + escapeHtml(activeNotice(v)) + '</p>' : ""}
        <div class="tags">${styleBadges}</div>
        <p class="meta"><strong>Schedule:</strong> ${escapeHtml(v.schedule.scheduleSummary)}</p>
        ${v.musicType === null ? (v.beginnerLesson || v.coverCharge ? '<p class="meta">' + [v.beginnerLesson ? "Beginner lesson included" : "", v.coverCharge ? "Cover: " + escapeHtml(v.coverCharge) : ""].filter(Boolean).join(" · ") + '</p>' : "") : `<p class="meta"><strong>Music:</strong> ${escapeHtml(musicLabel)}${v.beginnerLesson ? " · Beginner lesson included" : ""}${v.coverCharge ? ` · Cover: ${escapeHtml(v.coverCharge)}` : ""}</p>`}
        <p class="meta"><strong>Address:</strong> ${escapeHtml(v.address)}</p>
        ${v.description ? `<p class="meta">${escapeHtml(v.description)}</p>` : ""}
        <div class="card-foot">
          ${website ? `<a href="${escapeHtml(website)}" target="_blank" rel="noopener noreferrer">Website &rarr;</a>` : ""}
          ${calendar ? `<a href="${escapeHtml(calendar)}" target="_blank" rel="noopener noreferrer">Calendar &rarr;</a>` : ""}
          <a href="/?state=${encodeURIComponent(v.state)}&amp;metro=${encodeURIComponent(v.metro)}">View on Map</a>
        </div>
      </article>`;
}

function renderBandCard(b: Band, linkSpecialEvents = false): string {
  const website = safeHref(b.website);
  const styleBadges = b.styles.map((s) => `<span class="badge badge-style">${escapeHtml(s)}</span>`).join("");
  const gigsHtml = b.gigs.length
    ? `<p class="meta"><strong>Gigs (${b.gigs.length}):</strong> ${b.gigs
        .slice(0, 3)
        .map((g) => linkSpecialEvents && g.specialEventId ? `<a href="/events/${escapeHtml(encodeURIComponent(g.specialEventId))}">View event at ${escapeHtml(g.venueName)}</a>` : `${escapeHtml(g.venueName)} (${escapeHtml(g.scheduleText)})`)
        .join(" · ")}${b.gigs.length > 3 ? ` + ${b.gigs.length - 3} more` : ""}</p>`
    : "";

  return `      <article class="card"${linkSpecialEvents ? ` id="band-${escapeHtml(b.id)}"` : ""}>
        <div class="card-head">
          <div>
            <h3 class="card-title">${escapeHtml(b.name)}</h3>
            <p class="card-sub">${escapeHtml(b.city)}, ${escapeHtml(b.state)} · ${escapeHtml(b.subgenre)}</p>
          </div>
          <span class="badge">Live Band</span>
        </div>
        <div class="tags">${styleBadges}</div>
        ${b.bio ? `<p class="meta">${escapeHtml(b.bio)}</p>` : ""}
        ${gigsHtml}
        ${website ? `<div class="card-foot"><a href="${escapeHtml(website)}" target="_blank" rel="noopener noreferrer">Band Website &rarr;</a></div>` : ""}
      </article>`;
}

function renderMonthlyGigNextDate(band: Band, gig: BandGig): string {
  const state = (band.state || "TX").toUpperCase();
  const date = nextMonthlyGigDate(gig, cityTimeZone(state, gig.city, getStateTimeZone(state)));
  return date ? '<p class="meta" data-testid="gig-next-date"><strong>Next date:</strong> ' + escapeHtml(formatIsoDateLong(date)) + "</p>" : "";
}

function renderGigCard(band: Band, gig: BandGig): string {
  const eventUrl = safeHref(band.website) || safeHref(band.sourceUrl);
  return `      <article class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title">${escapeHtml(band.name)} at ${escapeHtml(gig.venueName)}</h3>
            <p class="card-sub">${escapeHtml(gig.city)}, ${escapeHtml(band.state)}</p>
          </div>
          <span class="badge">${escapeHtml(gig.frequency || "Live Gig")}</span>
        </div>
        <p class="meta"><strong>When:</strong> ${escapeHtml(gig.scheduleText)}</p>
        ${gig.frequency === "monthly" && gig.weekOfMonth?.length ? renderMonthlyGigNextDate(band, gig) : ""}
        ${gig.notes ? `<p class="meta">${escapeHtml(gig.notes)}</p>` : ""}
        ${eventUrl ? `<div class="card-foot"><a href="${escapeHtml(eventUrl)}" target="_blank" rel="noopener noreferrer">Event Details &rarr;</a></div>` : ""}
      </article>`;
}

function venueToLocalBusinessJsonLd(v: Venue): Record<string, unknown> {
  const website = safeHref(v.website);
  return {
    "@type": "LocalBusiness",
    name: v.name,
    description: v.description || `${v.styles.join(", ")} swing dancing in ${v.city}, ${v.state}. ${v.schedule.scheduleSummary}`,
    address: {
      "@type": "PostalAddress",
      streetAddress: v.address,
      addressLocality: v.city,
      addressRegion: v.state,
      addressCountry: "US",
    },
    geo: {
      "@type": "GeoCoordinates",
      latitude: v.lat,
      longitude: v.lng,
    },
    ...(website ? { url: website } : {}),
  };
}

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12,
};

/**
 * Date for a one-off gig, only when its schedule text names exactly one explicit
 * "Month D, YYYY" date (ranges like "January 8–10, 2027" or "also listed" dates are skipped).
 */
const MONTH_DAY_RE =
  /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+(\d{1,2})(?:\s*[\u2013-]\s*(\d{1,2}))?(?:,)?\s+(\d{4})\b/gi;
const MONTH_DAY_ANY_RE =
  /\b(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|June?|July?|Aug(?:ust)?|Sep(?:t(?:ember)?)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2}\b/i;

function oneOffGigDate(gig: BandGig): string | null {
  if (gig.frequency !== "one-off") return null;
  const text = gig.scheduleText || "";
  const found = [...text.matchAll(MONTH_DAY_RE)];
  if (found.length !== 1) return null;
  const m = found[0];
  if (m[3]) return null; // date range like "January 8-10, 2027"
  // Another month+day elsewhere in the text means more than one date is listed.
  const rest = text.slice(0, m.index ?? 0) + text.slice((m.index ?? 0) + m[0].length);
  if (MONTH_DAY_ANY_RE.test(rest)) return null;
  const month = MONTHS[m[1].slice(0, 3).toLowerCase()];
  const day = Number(m[2]);
  const year = m[4];
  if (!month || day < 1 || day > 31) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

const SCHEMA_DAYS = new Set(["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]);

/** Parse a single clock time like "7:30 PM", "7 PM", or "19:30" into "HH:MM"; null for anything else. */
function parseClock(value: string | null | undefined): string | null {
  if (!value) return null;
  const s = value.trim();
  let m = /^(\d{1,2}):(\d{2})$/.exec(s);
  if (m) {
    const h = Number(m[1]);
    const min = Number(m[2]);
    return h <= 23 && min <= 59 ? `${String(h).padStart(2, "0")}:${m[2]}` : null;
  }
  m = /^(\d{1,2})(?::(\d{2}))?\s*([AaPp])\.?[Mm]\.?$/.exec(s);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (h < 1 || h > 12 || min > 59) return null;
  const pm = m[3].toLowerCase() === "p";
  if (h === 12) h = pm ? 12 : 0;
  else if (pm) h += 12;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

/** End of an event from its recorded end time, or the same date when no end is known. */
function datesWithEnd(date: string, start: string | null, end: string | null, tz: string): { startDate: string; endDate: string } {
  const startDate = eventDateTime(date, start, tz);
  if (!end) return { startDate, endDate: date };
  const endDay = start && end < start ? addDaysIso(date, 1) : date;
  return { startDate, endDate: eventDateTime(endDay, end, tz) };
}

function endClock(value: string | null | undefined): string | null {
  if (!value) return null;
  const s = value.trim();
  if (/^midnight$/i.test(s)) return "00:00";
  if (/^noon$/i.test(s)) return "12:00";
  return parseClock(s.replace(/\s*\((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\)\s*$/i, ""));
}

function validIsoDate(date: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) return false;
  const d = new Date(date + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === date;
}

function nextMonthlyGigDate(gig: BandGig, tz: string, venue?: Venue): string | null {
  if (gig.frequency !== "monthly" || !gig.weekOfMonth?.length || !gig.dayOfWeek) return null;
  const day = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].indexOf(gig.dayOfWeek);
  if (day < 0) return null;
  const now = zonedNow(new Date(), tz);
  const schedule = {
    frequency: "monthly",
    daysOfWeek: [day],
    weekOfMonth: gig.weekOfMonth,
    lessonTime: null,
    socialTime: null,
    scheduleSummary: gig.scheduleText,
    excludedDates: venue?.schedule.excludedDates,
  };
  const start = parseClock(gig.startTime);
  const end = endClock(gig.endTime);
  const toMinutes = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3, 5));
  for (let i = 0; i <= 62; i++) {
    const date = addDaysIso(now.date, i);
    if (occurrenceOn(schedule, date) !== "confirmed") continue;
    if (i === 0) {
      // After today's gig ends, move on to the next monthly occurrence.
      const finish = end ? toMinutes(end) : start ? toMinutes(start) : null;
      const overnight = !!start && !!end && end < start;
      if (!overnight && finish !== null && now.minutes >= finish) continue;
    }
    return date;
  }
  return null;
}

/** Dates for gigs whose stored schedule identifies a specific day or a continuous date range. */
function gigScheduleDates(gig: BandGig): { date: string; endDate?: string } | null {
  const existing = oneOffGigDate(gig);
  if (existing) return validIsoDate(existing) ? { date: existing } : null;

  const frequency = (gig.frequency || "").toLowerCase();
  const text = gig.scheduleText || "";
  const found = [...text.matchAll(MONTH_DAY_RE)];
  if (found.length !== 1) return null;
  const m = found[0];
  const rest = text.slice(0, m.index ?? 0) + text.slice((m.index ?? 0) + m[0].length);
  if (MONTH_DAY_ANY_RE.test(rest)) return null;

  const month = MONTHS[m[1].slice(0, 3).toLowerCase()];
  const prefix = m[4] + "-" + String(month).padStart(2, "0") + "-";
  const date = prefix + String(Number(m[2])).padStart(2, "0");
  if (m[3]) {
    if (!["one-off", "annual", "select_dates"].includes(frequency)) return null;
    if (/e[.]g[.]|for example|verified|usually/i.test(text)) return null;
    const endDate = prefix + String(Number(m[3])).padStart(2, "0");
    return validIsoDate(date) && validIsoDate(endDate) && endDate >= date ? { date, endDate } : null;
  }
  if (!["select_dates", "annual", "occasional"].includes(frequency)) return null;
  // Skip examples, verification dates and dates mentioned as history within a series.
  if (/e[.]g[.]|for example|verified|usually|roughly|select|played|through|until|also listed|early show|late show|cancel|updated|no upcoming|including/i.test(text)) return null;
  return validIsoDate(date) ? { date } : null;
}

function gigToEventJsonLd(band: Band, gig: BandGig, ctx: { venues: Map<string, Venue>; pagePath: string }): Record<string, unknown> {
  const url = safeHref(band.website) || safeHref(band.sourceUrl);
  const linkedVenue = gig.venueId ? ctx.venues.get(gig.venueId) : undefined;
  // Some gigs link to a dance series held in different cities; don't copy another city's address.
  const alternateMatch = /(?:^|[,;(] )([A-Z][A-Za-z]+(?: [A-Z][A-Za-z]+)*),? ([A-Z]{2}) venue(?=[ ;,)])/.exec(gig.scheduleText || "");
  const alternate = alternateMatch && US_STATES[alternateMatch[2]] && linkedVenue &&
    alternateMatch[2] !== (linkedVenue.state || "").toUpperCase()
      ? { city: alternateMatch[1], state: alternateMatch[2] }
      : null;
  const differentCity = !!alternate || (!!linkedVenue && !!gig.city && slugify(linkedVenue.city) !== slugify(gig.city));
  const venue = differentCity ? undefined : linkedVenue;
  let city = venue?.city || gig.city;
  let state = (venue?.state || band.state || "TX").toUpperCase();
  let country = "US";
  if (!venue && gig.city) {
    const explicit = /^(.+?),\s*(.+)$/.exec(gig.city.trim());
    if (explicit && US_STATES[explicit[2].trim().toUpperCase()] && explicit[2].trim().length === 2) {
      city = explicit[1].trim();
      state = explicit[2].trim().toUpperCase();
    } else if (explicit && /^Taiwan$/i.test(explicit[2].trim())) {
      city = explicit[1].trim();
      state = "";
      country = "TW";
    }
  }
  if (alternate) {
    city = alternate.city;
    state = alternate.state;
  }
  const tz = country === "TW" ? "Asia/Taipei" : cityTimeZone(state, city, getStateTimeZone(state));
  const monthlyDate = nextMonthlyGigDate(gig, tz, venue);
  const days: { date: string; endDate?: string } | null = monthlyDate ? { date: monthlyDate } : gigScheduleDates(gig);
  const clock = parseClock(gig.startTime);
  const end = endClock(gig.endTime);
  let dates: { startDate: string; endDate: string } | null = null;
  if (days?.endDate) {
    dates = {
      startDate: eventDateTime(days.date, clock, tz),
      endDate: end ? eventDateTime(days.endDate, end, tz) : days.endDate,
    };
  } else if (days) {
    dates = datesWithEnd(days.date, clock, end, tz);
  }
  const weekly = gig.frequency === "weekly" && gig.dayOfWeek && SCHEMA_DAYS.has(gig.dayOfWeek);
  const performerUrl = bandUrl(band);
  const pageUrl = SITE_ORIGIN + ctx.pagePath;
  const venueUrl = venue
    ? SITE_ORIGIN + "/cities/" + citySlug(venue.city, (venue.state || state).toUpperCase()) + "#venue-" + encodeURIComponent(venue.id)
    : null;
  const organizer = venue?.organizer?.trim();
  const organizerUrl = organizer && venue
    ? (organizer.toLowerCase() === venue.name.trim().toLowerCase() ? safeHref(venue.website) : null)
    : null;
  const past = dates ? dates.endDate.slice(0, 10) < addDaysIso(zonedNow(new Date(), tz).date, -1) : false;
  // A different location may give its full street address at the start of the gig notes.
  const notesAddress = differentCity && gig.notes ? gig.notes.split(". ")[0].trim().replace(/[.]$/, "") : "";
  const useNotesAddress = !!notesAddress && /^[0-9].+/.test(notesAddress) &&
    notesAddress.toLowerCase().includes(", " + city.toLowerCase() + ", " + state.toLowerCase());
  const address = postalAddress(
    venue && !venue.locationApproximate ? venue.address : useNotesAddress ? notesAddress : null,
    city, state,
  );
  if (country !== "US") delete address.addressRegion;
  address.addressCountry = country;

  return {
    "@type": "DanceEvent",
    ...(dates ?? {}),
    ...(weekly
      ? {
          eventSchedule: {
            "@type": "Schedule",
            repeatFrequency: "P1W",
            byDay: "https://schema.org/" + gig.dayOfWeek,
            ...(clock ? { startTime: clock } : {}),
            ...(end ? { endTime: end } : {}),
          },
        }
      : {}),
    name: band.name + " Live Swing Dance at " + gig.venueName,
    description: gig.notes || band.name + " (" + band.subgenre + ") performing live swing music at " + gig.venueName + " — " + gig.scheduleText + ".",
    image: eventImage(gig),
    eventStatus: eventStatus(gig, gig.scheduleText),
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    location: {
      "@type": "Place",
      name: gig.venueName,
      address,
      ...(venue && !venue.locationApproximate && typeof venue.lat === "number" && typeof venue.lng === "number" && Number.isFinite(venue.lat) && Number.isFinite(venue.lng)
        ? { geo: { "@type": "GeoCoordinates", latitude: venue.lat, longitude: venue.lng } }
        : {}),
    },
    ...(organizer ? { organizer: { "@type": "Organization", name: organizer, ...(organizerUrl ? { url: organizerUrl } : {}) } } : {}),
    ...(band.name?.trim()
      ? {
          performer: {
            "@type": "MusicGroup",
            name: band.name,
            ...(band.subgenre ? { genre: band.subgenre } : {}),
            ...(performerUrl ? { url: performerUrl } : {}),
          },
        }
      : {}),
    offers: eventOffer({
      record: gig,
      cover: gig.cover,
      url: url || venueUrl || pageUrl,
      date: days?.date ?? null,
      past,
    }),
    ...(url ? { url } : {}),
  };
}


/** CollectionPage wrapper describing a city/state directory page, using only that page's own data. */
function collectionPageLd(opts: {
  title: string;
  description: string;
  path: string;
  about: string;
}): Record<string, unknown> {
  return {
    "@context": "https://schema.org",
    "@type": "CollectionPage",
    name: opts.title,
    description: opts.description,
    url: `${SITE_ORIGIN}${opts.path}`,
    about: { "@type": "Thing", name: opts.about },
    isPartOf: { "@type": "WebSite", name: "SwingDanceSpot", url: `${SITE_ORIGIN}/` },
    mainEntity: { "@id": `${SITE_ORIGIN}${opts.path}#venues` },
  };
}

export function renderStatesIndexHtml(venues: Venue[], bands: Band[]): string {
  const { states, cities } = groupDirectory(venues, bands);
  const totalGigs = bands.reduce((acc, b) => acc + b.gigs.length, 0);
  const title = pickTitle([
    `Swing Dancing by State — ${venues.length} Venues & ${bands.length} Live Bands`,
    `Swing Dancing by State — ${venues.length} Venues`,
  ]);
  const description = `Browse ${venues.length} verified swing dancing venues, ${bands.length} live swing bands, and ${totalGigs} recurring gigs across ${states.length} US states & DC and ${cities.length} cities.`;

  const cards = states
    .map((s) => {
      const topCities = s.cities
        .slice(0, 4)
        .map((c) => `<a href="/cities/${escapeHtml(c.slug)}">${escapeHtml(c.city)}</a>`)
        .join(", ");
      return `      <article class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title" style="margin:0;font-family:inherit;font-size:1.12rem;"><a href="/states/${escapeHtml(s.slug)}">${escapeHtml(s.name)}</a></h2>
            <p class="card-sub">${s.cities.length} ${s.cities.length === 1 ? "city" : "cities"}</p>
          </div>
          ${s.statewide ? '<span class="badge badge-statewide">Statewide Verified</span>' : '<span class="badge">Major Metro</span>'}
        </div>
        <p class="meta"><strong>${s.venues.length}</strong> venues · <strong>${s.bands.length}</strong> live bands · <strong>${s.gigCount}</strong> gigs</p>
        ${topCities ? `<p class="meta"><strong>Top cities:</strong> ${topCities}</p>` : ""}
        <div class="card-foot">
          <a href="/states/${escapeHtml(s.slug)}">Explore ${escapeHtml(s.name)} &rarr;</a>
          <a href="/?state=${encodeURIComponent(s.code)}">Open Map</a>
        </div>
      </article>`;
    })
    .join("\n");

  const itemListLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Swing Dancing Venues by US State",
    numberOfItems: states.length,
    itemListElement: states.map((s, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: `Swing Dancing in ${s.name}`,
      url: `${SITE_ORIGIN}/states/${s.slug}`,
    })),
  };

  const body = `    <nav class="breadcrumb" aria-label="Breadcrumb">
      <a href="/">Home</a> <span>/</span> <span>States</span>
    </nav>
    <h1>Swing Dancing Across the USA</h1>
    <p class="lead">Explore verified Lindy Hop, East Coast Swing, West Coast Swing, Balboa, Blues, and Shag social dances, weekly lessons, and live swing bands by state.</p>
    <div class="hero-actions">
      <a class="btn" href="/">Open Interactive Map</a>
      <a class="btn btn-secondary" href="/stats">View Scene Rankings</a>
    </div>
    <section class="stats-bar" aria-label="Nationwide totals">
      <div class="stat-card"><div class="stat-num">${venues.length}</div><div class="stat-label">Verified Venues</div></div>
      <div class="stat-card"><div class="stat-num">${states.length}</div><div class="stat-label">States &amp; DC</div></div>
      <div class="stat-card"><div class="stat-num">${cities.length}</div><div class="stat-label">Cities Covered</div></div>
      <div class="stat-card"><div class="stat-num">${bands.length}</div><div class="stat-label">Live Swing Bands</div></div>
      <div class="stat-card"><div class="stat-num">${totalGigs}</div><div class="stat-label">Live Band Gigs</div></div>
    </section>
    <section class="grid" aria-label="States directory">
${cards}
    </section>`;

  return renderPageShell({
    title,
    description,
    canonicalPath: "/states",
    jsonLd: [itemListLd],
    currentNav: "states",
    body,
  });
}

/** Pick the first title candidate that fits a ~60-character SERP title, else the shortest. */
function pickTitle(candidates: string[], max = 60): string {
  return candidates.find((t) => t.length <= max) ?? candidates.reduce((a, b) => (b.length < a.length ? b : a));
}

/** Shorten text to <= max chars at a word boundary (no ellipsis when it already fits). */
function clampWords(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const sp = cut.lastIndexOf(" ");
  return `${(sp > max * 0.5 ? cut.slice(0, sp) : cut).replace(/[\s—–,:;&-]+$/, "")}…`;
}

function topStyles(venues: Venue[], limit: number): string[] {
  const counts = new Map<string, number>();
  for (const v of venues) for (const s of v.styles) counts.set(s, (counts.get(s) ?? 0) + 1);
  return [...counts.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, limit)
    .map(([s]) => s);
}

function joinStyles(styles: string[]): string {
  if (styles.length <= 1) return styles.join("");
  return `${styles.slice(0, -1).join(", ")} & ${styles[styles.length - 1]}`;
}

/** Trim a description to <= max chars at a sentence/word boundary. */
function fitDescription(text: string, max = 155): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const cut = clean.slice(0, max - 1);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("; "));
  if (stop > max * 0.6) return cut.slice(0, stop + 1);
  return `${cut.slice(0, cut.lastIndexOf(" ")).replace(/[,;:]$/, "")}…`;
}

/** Append optional sentences while the whole description stays within max chars. */
function buildDescription(base: string, optional: string[], max = 155): string {
  let out = base.replace(/\s+/g, " ").trim();
  for (const part of optional) {
    if (!part) continue;
    const next = `${out} ${part}`.trim();
    if (next.length <= max) out = next;
  }
  return fitDescription(out, max);
}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Lesson hooks taken only from venue data: beginnerLesson flag and explicit "drop-in" wording. */
function venueMentionsDropIn(v: Venue): boolean {
  return /drop[- ]?in/i.test([v.lessonNotes, v.schedule?.scheduleSummary, v.coverCharge, v.description].filter(Boolean).join(" "));
}

function lessonFacts(venues: Venue[]): { beginner: number; dropIn: boolean } {
  const beginner = venues.filter((v) => v.beginnerLesson).length;
  const dropIn = venues.some((v) => venueMentionsDropIn(v));
  return { beginner, dropIn };
}

function lessonPhrase(venues: Venue[]): string {
  const { beginner, dropIn } = lessonFacts(venues);
  if (beginner > 0 && dropIn) return "beginner & drop-in lessons";
  if (beginner > 0) return "beginner lessons";
  if (dropIn) return "drop-in lessons";
  return "";
}

function venueLessonSentence(venues: Venue[]): string {
  const { beginner } = lessonFacts(venues);
  return beginner > 0 ? `Beginner lessons at ${plural(beginner, "venue")}.` : "";
}

function dropInSentence(venues: Venue[]): string {
  return lessonFacts(venues).dropIn ? "Drop-in lessons too." : "";
}

function countTitleCandidates(prefix: string, place: string, n: number, bandCount: number, lessons: string): string[] {
  const w = n === 1 ? "Venue" : "Venues";
  const lessonWord = lessons ? "Lessons" : "";
  const out: string[] = [];
  if (bandCount > 0) {
    out.push(`${prefix} ${place} — ${n} ${w}, Live Bands & Socials`);
    out.push(`${prefix} ${place} — ${n} ${w} & Live Bands`);
  } else {
    out.push(`${prefix} ${place} — ${n} ${w}, Socials${lessonWord ? ` & ${lessonWord}` : ""}`);
  }
  out.push(`${prefix} ${place} — ${n} ${w} & Socials`);
  out.push(`${prefix} ${place}: ${n} ${w}`);
  out.push(`${prefix} ${place}`);
  return out;
}

export function citySeoTitle(city: CitySummary, bandCount = 0): string {
  const place = `${city.city}, ${city.state}`;
  return pickTitle(countTitleCandidates("Swing Dancing in", place, city.venues.length, bandCount, lessonPhrase(city.venues)));
}

export function citySeoDescription(
  city: CitySummary,
  stateName_: string,
  weeklyCount: number,
  bandCount: number,
): string {
  const place = `${city.city}, ${city.state}`;
  const weekly = weeklyCount > 0 ? `, ${weeklyCount} weekly ${weeklyCount === 1 ? "social" : "socials"}` : "";
  const bands = bandCount > 0 ? ` & ${plural(bandCount, "live swing band")}` : "";
  const styles = topStyles(city.venues, 3);
  const base = `Swing dancing in ${place}: ${plural(city.venues.length, "verified venue")}${weekly}${bands}.`;
  const optional: string[] = [];
  const lessons = venueLessonSentence(city.venues);
  if (lessons) optional.push(lessons);
  if (styles.length) optional.push(`Dance ${styles[0]}.`);
  const dropIn = dropInSentence(city.venues);
  if (dropIn) optional.push(dropIn);
  if (styles.length > 1) optional.push(`Also ${joinStyles(styles.slice(1))}.`);
  if (stateName_) optional.push(`See nights, prices & schedules in ${city.city}, ${stateName_}.`);
  optional.push(`See nights, prices & schedules in ${city.city}.`);
  optional.push("See nights, prices & schedules.");
  let out = buildDescription(base, optional);
  if (styles.length && !/Dance /.test(out)) {
    out = buildDescription(out, [`Styles: ${styles[0]}.`, `${styles[0]}.`]);
  }
  return out;
}

export function stateSeoTitle(state: StateSummary): string {
  // DC's only city is Washington, so name the district to avoid a duplicate title with /cities/washington-dc.
  const place = state.name === "District of Columbia" ? "Washington, DC" : state.name;
  if (state.name === "District of Columbia") {
    return pickTitle([
      `Swing Dancing in Washington, DC — ${state.venues.length} Venues in the District`,
      `Swing Dancing in DC — ${state.venues.length} Venues & Live Bands`,
    ]);
  }
  return pickTitle(countTitleCandidates("Swing Dancing in", place, state.venues.length, state.bands.length, lessonPhrase(state.venues)));
}

export function stateSeoDescription(state: StateSummary, weeklyCount: number, topCityNames: string): string {
  const weekly = weeklyCount > 0 ? `, ${weeklyCount} weekly ${weeklyCount === 1 ? "social" : "socials"}` : "";
  const b = state.bands.length;
  const bands = b > 0 ? ` & ${plural(b, "live swing band")}` : "";
  const styles = topStyles(state.venues, 3);
  const statePlace = state.name === "District of Columbia" ? "Washington, DC" : state.name;
  const cities = state.cities.length;
  const base = `Swing dancing in ${statePlace}: ${plural(state.venues.length, "verified venue")}${weekly}${bands} across ${plural(cities, "city", "cities")}.`;
  const optional: string[] = [];
  const lessons = venueLessonSentence(state.venues);
  if (lessons) optional.push(lessons);
  if (styles.length) optional.push(`Dance ${styles[0]}.`);
  const dropIn = dropInSentence(state.venues);
  if (dropIn) optional.push(dropIn);
  if (topCityNames) optional.push(`Find socials in ${topCityNames}.`);
  if (styles.length > 1) optional.push(`Also ${joinStyles(styles.slice(1))}.`);
  optional.push("See nights, prices & schedules.");
  let out = buildDescription(base, optional);
  if (styles.length && !/Dance |Styles: /.test(out)) {
    out = buildDescription(out, [`Styles: ${styles[0]}.`]);
  }
  return out;
}

export interface GigSeoContext {
  /** Approved venues in other states that host gigs by this state's bands. */
  extraVenues?: Venue[];
  /** Special events to list on a city page. */
  specialEvents?: SpecialEvent[];
}

function gigLdContext(state: StateSummary, pagePath: string, ctx?: GigSeoContext): { venues: Map<string, Venue>; pagePath: string } {
  const venues = new Map<string, Venue>();
  for (const v of [...state.venues, ...(ctx?.extraVenues ?? [])]) venues.set(v.id, v);
  return { venues, pagePath };
}

export function renderStatePageHtml(state: StateSummary, ctx?: GigSeoContext): string {
  const weeklyCount = state.venues.filter((v) => v.schedule.frequency === "weekly").length;
  const title = stateSeoTitle(state);
  const topCityNames = state.cities
    .slice(0, 4)
    .map((c) => c.city)
    .join(", ");
  const description = stateSeoDescription(state, weeklyCount, topCityNames);

  const cityChips = state.cities
    .map(
      (c) =>
        `      <li><a class="chip" href="/cities/${escapeHtml(c.slug)}">${escapeHtml(c.city)} <span class="chip-count">${c.venues.length}</span></a></li>`,
    )
    .join("\n");

  const stateGigContext = gigLdContext(state, "/states/" + state.slug, ctx);
  const venueCards = state.venues.map((v) => renderVenueCard(v, true)).join("\n");
  const bandCards = state.bands.map((b) => renderBandCard(b)).join("\n");
  const gigEntries: { band: Band; gig: BandGig }[] = [];
  for (const band of state.bands) {
    for (const gig of band.gigs) gigEntries.push({ band, gig });
  }
  const gigCards = gigEntries.map(({ band, gig }) => renderGigCard(band, gig)).join("\n");

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_ORIGIN}/` },
      { "@type": "ListItem", position: 2, name: "States", item: `${SITE_ORIGIN}/states` },
      { "@type": "ListItem", position: 3, name: state.name, item: `${SITE_ORIGIN}/states/${state.slug}` },
    ],
  };

  const venueListLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `Swing Dancing Venues in ${state.name}`,
    numberOfItems: state.venues.length,
    itemListElement: state.venues.map((v, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      item: venueToLocalBusinessJsonLd(v),
    })),
  };

  const jsonLd: unknown[] = [
    breadcrumbLd,
    { ...venueListLd, "@id": `${SITE_ORIGIN}/states/${state.slug}#venues` },
    collectionPageLd({
      title,
      description,
      path: `/states/${state.slug}`,
      about: `Swing dancing in ${state.name}`,
    }),
  ];
  if (gigEntries.length > 0) {
    jsonLd.push({
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: `Live Swing Band Gigs in ${state.name}`,
      numberOfItems: gigEntries.length,
      itemListElement: gigEntries.slice(0, 30).map(({ band, gig }, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        item: gigToEventJsonLd(band, gig, stateGigContext),
      })),
    });
  }

  const body = `    <nav class="breadcrumb" aria-label="Breadcrumb">
      <a href="/">Home</a> <span>/</span> <a href="/states">States</a> <span>/</span> <span>${escapeHtml(state.name)}</span>
    </nav>
    <h1>Swing Dancing in ${escapeHtml(state.name)}</h1>
    <p class="lead">Discover ${state.venues.length} verified swing dancing venues, ${weeklyCount} weekly social dances, and ${state.bands.length} live swing bands across ${state.cities.length} ${state.cities.length === 1 ? "city" : "cities"} in ${escapeHtml(state.name)}.</p>
    <div class="hero-actions">
      <a class="btn" href="/?state=${encodeURIComponent(state.code)}">Open ${escapeHtml(state.name)} on Interactive Map</a>
      <a class="btn btn-secondary" href="/states">All States</a>
    </div>
    <section class="stats-bar" aria-label="${escapeHtml(state.name)} swing stats">
      <div class="stat-card"><div class="stat-num">${state.venues.length}</div><div class="stat-label">Verified Venues</div></div>
      <div class="stat-card"><div class="stat-num">${weeklyCount}</div><div class="stat-label">Weekly Dances</div></div>
      <div class="stat-card"><div class="stat-num">${state.cities.length}</div><div class="stat-label">Cities</div></div>
      <div class="stat-card"><div class="stat-num">${state.bands.length}</div><div class="stat-label">Live Swing Bands</div></div>
      <div class="stat-card"><div class="stat-num">${state.gigCount}</div><div class="stat-label">Live Band Gigs</div></div>
    </section>

    <h2>Cities in ${escapeHtml(state.name)}</h2>
    <ul class="chip-list">
${cityChips}
    </ul>

    <h2>Verified Swing Dance Venues in ${escapeHtml(state.name)} (${state.venues.length})</h2>
    <section class="grid" aria-label="Venues in ${escapeHtml(state.name)}">
${venueCards}
    </section>
${
  state.bands.length > 0
    ? `
    <h2>Live Swing Bands in ${escapeHtml(state.name)} (${state.bands.length})</h2>
    <section class="grid" aria-label="Live swing bands in ${escapeHtml(state.name)}">
${bandCards}
    </section>`
    : ""
}${
  gigEntries.length > 0
    ? `
    <h2>Live Swing Band Gigs in ${escapeHtml(state.name)} (${gigEntries.length})</h2>
    <section class="grid" aria-label="Live gigs in ${escapeHtml(state.name)}">
${gigCards}
    </section>`
    : ""
}`;

  return renderPageShell({
    title,
    description,
    canonicalPath: `/states/${state.slug}`,
    jsonLd,
    currentNav: "states",
    body,
  });
}

export function renderCityPageHtml(city: CitySummary, state: StateSummary, ctx?: GigSeoContext): string {
  const weeklyCount = city.venues.filter((v) => v.schedule.frequency === "weekly").length;
  const normCity = slugify(city.city);
  const normMetro = slugify(city.metro);
  const cityBands = state.bands.filter(
    (b) => slugify(b.city) === normCity || (normMetro && slugify(b.metro) === normMetro),
  );
  const gigEntries: { band: Band; gig: BandGig }[] = [];
  for (const band of state.bands) {
    for (const gig of band.gigs) {
      if (gig.specialEventId && (ctx?.specialEvents ?? []).some((e) => e.id === gig.specialEventId)) continue;
      if (slugify(gig.city) === normCity || city.venues.some((v) => v.id === gig.venueId)) {
        gigEntries.push({ band, gig });
      }
    }
  }

  const title = citySeoTitle(city, cityBands.length);
  const description = citySeoDescription(city, state.name, weeklyCount, cityBands.length);

  const cityGigContext = gigLdContext(state, "/cities/" + city.slug, ctx);
  const venueCards = city.venues.map((v) => renderVenueCard(v, false)).join("\n");
  const bandCards = cityBands.map((b) => renderBandCard(b, true)).join("\n");
  const gigCards = gigEntries.map(({ band, gig }) => renderGigCard(band, gig)).join("\n");

  const citySpecialEvents = (ctx?.specialEvents ?? [])
    .filter((e) => {
      if (isSpecialEventPast(e)) return false;
      if ((e.state || "TX").toUpperCase() !== city.state.toUpperCase()) return false;
      // Show events in this city, plus wider-metro events on the metro's main city page.
      return slugify(e.city) === normCity || (normCity === normMetro && slugify(e.metro || "") === normMetro);
    })
    .sort((a, b) => a.date.localeCompare(b.date) || a.title.localeCompare(b.title));

  const nearbyCities = state.cities
    .filter((c) => c.slug !== city.slug)
    .slice(0, 12)
    .map(
      (c) =>
        `      <li><a class="chip" href="/cities/${escapeHtml(c.slug)}">${escapeHtml(c.city)} <span class="chip-count">${c.venues.length}</span></a></li>`,
    )
    .join("\n");

  const breadcrumbLd = {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: [
      { "@type": "ListItem", position: 1, name: "Home", item: `${SITE_ORIGIN}/` },
      { "@type": "ListItem", position: 2, name: "States", item: `${SITE_ORIGIN}/states` },
      { "@type": "ListItem", position: 3, name: state.name, item: `${SITE_ORIGIN}/states/${state.slug}` },
      { "@type": "ListItem", position: 4, name: `${city.city}, ${city.state}`, item: `${SITE_ORIGIN}/cities/${city.slug}` },
    ],
  };

  const venueListLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: `Swing Dancing Venues in ${city.city}, ${city.state}`,
    numberOfItems: city.venues.length,
    itemListElement: city.venues.map((v, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      item: venueToLocalBusinessJsonLd(v),
    })),
  };

  const jsonLd: unknown[] = [
    breadcrumbLd,
    { ...venueListLd, "@id": `${SITE_ORIGIN}/cities/${city.slug}#venues` },
    collectionPageLd({
      title,
      description,
      path: `/cities/${city.slug}`,
      about: `Swing dancing in ${city.city}, ${city.state}`,
    }),
  ];
  if (gigEntries.length > 0) {
    jsonLd.push({
      "@context": "https://schema.org",
      "@type": "ItemList",
      name: `Live Swing Band Gigs in ${city.city}, ${city.state}`,
      numberOfItems: gigEntries.length,
      itemListElement: gigEntries.slice(0, 20).map(({ band, gig }, idx) => ({
        "@type": "ListItem",
        position: idx + 1,
        item: gigToEventJsonLd(band, gig, cityGigContext),
      })),
    });
  }

  const mapUrl = `/?state=${encodeURIComponent(city.state)}&amp;metro=${encodeURIComponent(city.metro)}`;

  const body = `    <nav class="breadcrumb" aria-label="Breadcrumb">
      <a href="/">Home</a> <span>/</span> <a href="/states">States</a> <span>/</span> <a href="/states/${escapeHtml(state.slug)}">${escapeHtml(state.name)}</a> <span>/</span> <span>${escapeHtml(city.city)}, ${escapeHtml(city.state)}</span>
    </nav>
    <h1>Swing Dancing in ${escapeHtml(city.city)}, ${escapeHtml(city.state)}</h1>
    <p class="lead">${city.venues.length} verified swing dancing ${city.venues.length === 1 ? "venue" : "venues"}${weeklyCount ? ` (${weeklyCount} weekly)` : ""} and ${cityBands.length} local live swing ${cityBands.length === 1 ? "band" : "bands"} in ${escapeHtml(city.city)}, ${escapeHtml(state.name)}.</p>
    <div class="hero-actions">
      <a class="btn" href="${mapUrl}">Open ${escapeHtml(city.city)} on Interactive Map</a>
      <a class="btn btn-secondary" href="/states/${escapeHtml(state.slug)}">All ${escapeHtml(state.name)} Venues</a>
    </div>
    <section class="stats-bar" aria-label="${escapeHtml(city.city)} swing stats">
      <div class="stat-card"><div class="stat-num">${city.venues.length}</div><div class="stat-label">Verified ${city.venues.length === 1 ? "Venue" : "Venues"}</div></div>
      <div class="stat-card"><div class="stat-num">${weeklyCount}</div><div class="stat-label">Weekly Dances</div></div>
      <div class="stat-card"><div class="stat-num">${cityBands.length}</div><div class="stat-label">Local Bands</div></div>
      <div class="stat-card"><div class="stat-num">${gigEntries.length}</div><div class="stat-label">Local Gigs</div></div>
    </section>

${
  citySpecialEvents.length > 0
    ? `<h2>Upcoming Special Events in ${escapeHtml(city.city)} (${citySpecialEvents.length})</h2>
    <section class="grid" aria-label="Upcoming special events in ${escapeHtml(city.city)}">
${citySpecialEvents.map(renderSpecialEventCard).join(String.fromCharCode(10))}
    </section>
    `
    : ""
}<h2>Swing Dance Venues in ${escapeHtml(city.city)}, ${escapeHtml(city.state)}</h2>
    <section class="grid" aria-label="Venues in ${escapeHtml(city.city)}">
${venueCards}
    </section>
${
  cityBands.length > 0
    ? `
    <h2>Live Swing Bands in the ${escapeHtml(city.metro)} Area (${cityBands.length})</h2>
    <section class="grid" aria-label="Local swing bands">
${bandCards}
    </section>`
    : ""
}${
  gigEntries.length > 0
    ? `
    <h2>Live Band Gigs in ${escapeHtml(city.city)} (${gigEntries.length})</h2>
    <section class="grid" aria-label="Local gigs">
${gigCards}
    </section>`
    : ""
}${
  nearbyCities
    ? `
    <h2>More Swing Dancing Cities in ${escapeHtml(state.name)}</h2>
    <ul class="chip-list">
${nearbyCities}
    </ul>`
    : ""
}`;

  return renderPageShell({
    title,
    description,
    canonicalPath: `/cities/${city.slug}`,
    jsonLd,
    currentNav: "states",
    body,
  });
}

export function renderNotFoundHtml(heading: string, message: string): string {
  return renderPageShell({
    title: `${heading} | SwingDanceSpot`,
    description: message,
    canonicalPath: "/states",
    jsonLd: [],
    body: `    <h1>${escapeHtml(heading)}</h1>
    <p class="lead">${escapeHtml(message)}</p>
    <div class="hero-actions">
      <a class="btn" href="/states">Browse States Directory</a>
      <a class="btn btn-secondary" href="/">Open Interactive Map</a>
    </div>`,
  });
}

export function renderSitemapXml(venues: Venue[], bands: Band[], eventIds: string[] = []): string {
  const { states, cities } = groupDirectory(venues, bands);
  const urls: { loc: string; priority: string; changefreq: string }[] = [
    { loc: `${SITE_ORIGIN}/`, priority: "1.0", changefreq: "daily" },
    { loc: `${SITE_ORIGIN}/events`, priority: "0.9", changefreq: "daily" },
    { loc: `${SITE_ORIGIN}/stats`, priority: "0.8", changefreq: "weekly" },
    { loc: `${SITE_ORIGIN}/states`, priority: "0.9", changefreq: "weekly" },
    ...states.map((s) => ({
      loc: `${SITE_ORIGIN}/states/${s.slug}`,
      priority: "0.8",
      changefreq: "weekly",
    })),
    ...cities.map((c) => ({
      loc: `${SITE_ORIGIN}/cities/${c.slug}`,
      priority: "0.7",
      changefreq: "weekly",
    })),
    // Every special event keeps its own crawlable URL, including events that already took place.
    ...eventIds.map((id) => ({
      loc: `${SITE_ORIGIN}/events/${encodeURIComponent(id)}`,
      priority: "0.6",
      changefreq: "weekly",
    })),
  ];

  const entries = urls
    .map(
      (u) =>
        `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`,
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</urlset>
`;
}

/** Aggressive AI training / scraping crawlers blocked in robots.txt (standard search engines stay allowed). */
export const BLOCKED_AI_CRAWLERS = [
  "GPTBot",
  "ChatGPT-User",
  "OAI-SearchBot",
  "ClaudeBot",
  "Claude-Web",
  "anthropic-ai",
  "Bytespider",
  "CCBot",
  "Amazonbot",
  "Google-Extended",
  "PerplexityBot",
  "Meta-ExternalAgent",
  "Diffbot",
  "Omgilibot",
  "FacebookBot",
] as const;

export function renderRobotsTxt(): string {
  const lines: string[] = [
    "User-agent: *",
    "Allow: /",
    "Allow: /states/",
    "Allow: /cities/",
    "Allow: /events",
    "Allow: /stats",
    "Disallow: /admin",
    "Disallow: /api/",
    "",
  ];
  for (const bot of BLOCKED_AI_CRAWLERS) {
    lines.push(`User-agent: ${bot}`, "Disallow: /", "");
  }
  lines.push(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`, "");
  return lines.join("\n");
}

export interface StatesDirectoryCounts {
  venueCities: { state: string; city: string; count: number }[];
  bandCounts: Map<string, number>;
  gigCounts: Map<string, number>;
}

export function renderStatesIndexFromCounts(data: StatesDirectoryCounts): string {
  const byState = new Map<
    string,
    { venueCount: number; cities: Map<string, { city: string; slug: string; count: number }> }
  >();
  let totalVenues = 0;

  for (const row of data.venueCities) {
    const code = row.state.toUpperCase();
    totalVenues += row.count;
    let entry = byState.get(code);
    if (!entry) {
      entry = { venueCount: 0, cities: new Map() };
      byState.set(code, entry);
    }
    entry.venueCount += row.count;
    const cSlug = citySlug(row.city, code);
    const existing = entry.cities.get(cSlug);
    if (existing) existing.count += row.count;
    else entry.cities.set(cSlug, { city: row.city, slug: cSlug, count: row.count });
  }

  let totalBands = 0;
  for (const n of data.bandCounts.values()) totalBands += n;
  let totalGigs = 0;
  for (const n of data.gigCounts.values()) totalGigs += n;

  const states = [...byState.entries()]
    .map(([code, entry]) => {
      const name = stateName(code);
      const slug = stateSlugFromCode(code);
      const cities = [...entry.cities.values()].sort((a, b) => b.count - a.count || a.city.localeCompare(b.city));
      return {
        code,
        name,
        slug,
        statewide: STATEWIDE_STATES.has(code),
        venueCount: entry.venueCount,
        bandCount: data.bandCounts.get(code) ?? 0,
        gigCount: data.gigCounts.get(code) ?? 0,
        cities,
      };
    })
    .sort((a, b) => b.venueCount - a.venueCount || a.name.localeCompare(b.name));

  const totalCities = states.reduce((acc, s) => acc + s.cities.length, 0);
  const title = pickTitle([
    `Swing Dancing by State — ${totalVenues} Venues & ${totalBands} Live Bands`,
    `Swing Dancing by State — ${totalVenues} Venues`,
  ]);
  const description = `Browse ${totalVenues} verified swing dancing venues, ${totalBands} live swing bands, and ${totalGigs} recurring gigs across ${states.length} US states & DC and ${totalCities} cities.`;

  const cards = states
    .map((s) => {
      const topCities = s.cities
        .slice(0, 4)
        .map((c) => `<a href="/cities/${escapeHtml(c.slug)}">${escapeHtml(c.city)}</a>`)
        .join(", ");
      return `      <article class="card">
        <div class="card-head">
          <div>
            <h2 class="card-title" style="margin:0;font-family:inherit;font-size:1.12rem;"><a href="/states/${escapeHtml(s.slug)}">${escapeHtml(s.name)}</a></h2>
            <p class="card-sub">${s.cities.length} ${s.cities.length === 1 ? "city" : "cities"}</p>
          </div>
          ${s.statewide ? '<span class="badge badge-statewide">Statewide Verified</span>' : '<span class="badge">Major Metro</span>'}
        </div>
        <p class="meta"><strong>${s.venueCount}</strong> venues · <strong>${s.bandCount}</strong> live bands · <strong>${s.gigCount}</strong> gigs</p>
        ${topCities ? `<p class="meta"><strong>Top cities:</strong> ${topCities}</p>` : ""}
        <div class="card-foot">
          <a href="/states/${escapeHtml(s.slug)}">Explore ${escapeHtml(s.name)} &rarr;</a>
          <a href="/?state=${encodeURIComponent(s.code)}">Open Map</a>
        </div>
      </article>`;
    })
    .join("\n");

  const itemListLd = {
    "@context": "https://schema.org",
    "@type": "ItemList",
    name: "Swing Dancing Venues by US State",
    numberOfItems: states.length,
    itemListElement: states.map((s, idx) => ({
      "@type": "ListItem",
      position: idx + 1,
      name: `Swing Dancing in ${s.name}`,
      url: `${SITE_ORIGIN}/states/${s.slug}`,
    })),
  };

  const body = `    <nav class="breadcrumb" aria-label="Breadcrumb">
      <a href="/">Home</a> <span>/</span> <span>States</span>
    </nav>
    <h1>Swing Dancing Across the USA</h1>
    <p class="lead">Explore verified Lindy Hop, East Coast Swing, West Coast Swing, Balboa, Blues, and Shag social dances, weekly lessons, and live swing bands by state.</p>
    <div class="hero-actions">
      <a class="btn" href="/">Open Interactive Map</a>
      <a class="btn btn-secondary" href="/stats">View Scene Rankings</a>
    </div>
    <section class="stats-bar" aria-label="Nationwide totals">
      <div class="stat-card"><div class="stat-num">${totalVenues}</div><div class="stat-label">Verified Venues</div></div>
      <div class="stat-card"><div class="stat-num">${states.length}</div><div class="stat-label">States &amp; DC</div></div>
      <div class="stat-card"><div class="stat-num">${totalCities}</div><div class="stat-label">Cities Covered</div></div>
      <div class="stat-card"><div class="stat-num">${totalBands}</div><div class="stat-label">Live Swing Bands</div></div>
      <div class="stat-card"><div class="stat-num">${totalGigs}</div><div class="stat-label">Live Band Gigs</div></div>
    </section>
    <section class="grid" aria-label="States directory">
${cards}
    </section>`;

  return renderPageShell({
    title,
    description,
    canonicalPath: "/states",
    jsonLd: [itemListLd],
    currentNav: "states",
    body,
  });
}

export function renderSitemapXmlFromLocations(
  locations: { state: string; city: string; venueCount: number }[],
  eventIds: string[] = [],
): string {
  const stateTotals = new Map<string, number>();
  const cityTotals = new Map<string, number>();

  for (const row of locations) {
    const code = row.state.toUpperCase();
    stateTotals.set(code, (stateTotals.get(code) ?? 0) + row.venueCount);
    const cSlug = citySlug(row.city, code);
    cityTotals.set(cSlug, (cityTotals.get(cSlug) ?? 0) + row.venueCount);
  }

  const states = [...stateTotals.entries()]
    .map(([code, count]) => ({ code, name: stateName(code), slug: stateSlugFromCode(code), count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));

  const cities = [...cityTotals.entries()]
    .map(([slug, count]) => ({ slug, count }))
    .sort((a, b) => b.count - a.count || a.slug.localeCompare(b.slug));

  const urls: { loc: string; priority: string; changefreq: string }[] = [
    { loc: `${SITE_ORIGIN}/`, priority: "1.0", changefreq: "daily" },
    { loc: `${SITE_ORIGIN}/events`, priority: "0.9", changefreq: "daily" },
    { loc: `${SITE_ORIGIN}/stats`, priority: "0.8", changefreq: "weekly" },
    { loc: `${SITE_ORIGIN}/states`, priority: "0.9", changefreq: "weekly" },
    ...states.map((s) => ({
      loc: `${SITE_ORIGIN}/states/${s.slug}`,
      priority: "0.8",
      changefreq: "weekly",
    })),
    ...cities.map((c) => ({
      loc: `${SITE_ORIGIN}/cities/${c.slug}`,
      priority: "0.7",
      changefreq: "weekly",
    })),
    // Every special event keeps its own crawlable URL, including events that already took place.
    ...eventIds.map((id) => ({
      loc: `${SITE_ORIGIN}/events/${encodeURIComponent(id)}`,
      priority: "0.6",
      changefreq: "weekly",
    })),
  ];

  const entries = urls
    .map(
      (u) =>
        `  <url>\n    <loc>${escapeXml(u.loc)}</loc>\n    <changefreq>${u.changefreq}</changefreq>\n    <priority>${u.priority}</priority>\n  </url>`,
    )
    .join("\n");

  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${entries}
</urlset>
`;
}

export interface SpaSeoCounts {
  venues: number;
  bands: number;
  gigs: number;
  states: number;
  cities: number;
}

export function spaSeoCountsFromDirectory(data: StatesDirectoryCounts): SpaSeoCounts {
  const states = new Set<string>();
  const cities = new Set<string>();
  let venues = 0;
  for (const row of data.venueCities) {
    const code = row.state.toUpperCase();
    states.add(code);
    cities.add(`${code}|${row.city.trim().toLowerCase()}`);
    venues += row.count;
  }
  let bands = 0;
  for (const n of data.bandCounts.values()) bands += n;
  let gigs = 0;
  for (const n of data.gigCounts.values()) gigs += n;
  return { venues, bands, gigs, states: states.size, cities: cities.size };
}

export function injectSpaSeoHtml(
  html: string,
  route: "/" | "/stats" | "/bands",
  counts?: SpaSeoCounts | null,
): string {
  const isStats = route === "/stats";
  const isBands = route === "/bands";
  const canonical = `${SITE_ORIGIN}${route === "/" ? "/" : route}`;
  const c = counts && counts.venues > 0 ? counts : null;

  let title: string;
  let description: string;
  if (isStats) {
    title = "Swing Dance Scene Rankings — Best US Cities & States";
    description = c
      ? `Compare swing dance scenes across ${c.cities} US cities & ${c.states} states with our Scene Vitality Score: weekly dances, live bands, styles & beginner nights.`
      : "Compare swing dancing scenes across US metros and states with our 100-point Scene Vitality Score — weekly dances, live swing bands, style diversity, and beginner-friendly nights.";
  } else if (isBands) {
    title = c
      ? pickTitle([
          `Live Swing Bands — ${c.bands} Bands & ${c.gigs} Gigs Across the USA`,
          `Live Swing Bands — ${c.bands} Bands Across the USA`,
        ])
      : "Live Swing Bands & Gigs Across the USA | SwingDanceSpot";
    description = c
      ? `Find ${c.bands} verified live swing bands and ${c.gigs} gigs across the USA — big bands, small combos & jazz groups playing Lindy Hop, swing & blues dances.`
      : "Find verified live swing bands and their gigs across the USA — big bands, small combos, and jazz groups playing Lindy Hop, swing, and blues dances.";
  } else {
    title = c
      ? pickTitle([
          `Swing Dancing Near Me — ${c.venues} Venues & ${c.bands} Live Bands`,
          `Swing Dancing Near Me — ${c.venues} Venues & Live Bands`,
          "Swing Dancing Near Me — Venues & Live Bands Across the USA",
        ])
      : "Swing Dancing Near Me — Venues & Live Bands Across the USA";
    description = c
      ? `Find swing dancing near you: ${c.venues} verified venues, ${c.bands} live swing bands & weekly socials in ${c.cities} US cities. Lindy Hop, East Coast, West Coast & Balboa.`
      : "Find swing dancing near you: verified Lindy Hop, East Coast Swing, West Coast Swing, Balboa, Blues, and Shag socials, weekly lessons, and live swing bands across the USA.";
  }
  description = fitDescription(description, 155);

  const websiteLd = {
    "@type": "WebSite",
    "@id": `${SITE_ORIGIN}/#website`,
    name: "SwingDanceSpot",
    url: `${SITE_ORIGIN}/`,
    description,
    sameAs: ["https://x.com/SwingDanceSpot"],
    publisher: { "@id": `${SITE_ORIGIN}/#organization` },
    potentialAction: {
      "@type": "SearchAction",
      target: `${SITE_ORIGIN}/?q={search_term_string}`,
      "query-input": "required name=search_term_string",
    },
  };
  const organizationLd = {
    "@type": "Organization",
    "@id": `${SITE_ORIGIN}/#organization`,
    name: "SwingDanceSpot",
    url: `${SITE_ORIGIN}/`,
    logo: `${SITE_ORIGIN}/icon-512.png`,
    sameAs: ["https://x.com/SwingDanceSpot"],
  };

  const jsonLd =
    isStats || isBands
      ? {
          "@context": "https://schema.org",
          "@type": "CollectionPage",
          name: title,
          description,
          url: canonical,
          isPartOf: { "@type": "WebSite", name: "SwingDanceSpot", url: `${SITE_ORIGIN}/` },
        }
      : {
          "@context": "https://schema.org",
          "@graph": [websiteLd, organizationLd],
        };

  const seoHeadBlock = [
    `    <link rel="canonical" href="${escapeHtml(canonical)}" />`,
    `    <meta property="og:site_name" content="SwingDanceSpot" />`,
    `    <meta property="og:type" content="website" />`,
    `    <meta property="og:title" content="${escapeHtml(title)}" />`,
    `    <meta property="og:description" content="${escapeHtml(description)}" />`,
    `    <meta property="og:url" content="${escapeHtml(canonical)}" />`,
`    <meta property="og:image" content="${DEFAULT_EVENT_IMAGE}" />`,
    `    <meta name="twitter:card" content="summary" />`,
    `    <meta name="twitter:title" content="${escapeHtml(title)}" />`,
    `    <meta name="twitter:description" content="${escapeHtml(description)}" />`,
    `    <script type="application/ld+json">${safeJsonLd(jsonLd)}</script>`,
  ].join("\n");

  let out = html.replace(/<title>[\s\S]*?<\/title>/i, `<title>${escapeHtml(title)}</title>`);
  out = out.replace(
    /<meta\s+name=["']description["'][\s\S]*?\/?>/i,
    `<meta name="description" content="${escapeHtml(description)}" />`,
  );
  if (/<\/head>/i.test(out)) {
    out = out.replace(/<\/head>/i, `${seoHeadBlock}\n  </head>`);
  }
  // Server-rendered <h1> for crawlers, placed just before #root so React (createRoot,
  // which only replaces #root's children) keeps it after mount. Visually hidden, so no layout change.
  const h1 = isStats
    ? "US Swing Scene Rankings — Swing Dance Scenes Across the USA"
    : isBands
      ? "Live Swing Bands & Gigs Across the USA"
      : "SwingDanceSpot — Swing Dancing Venues & Live Bands Across the USA";
  const h1Html = `<h1 data-ssr-heading style="position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0">${escapeHtml(h1)}</h1>`;
  if (!/data-ssr-heading/.test(out)) {
    if (/<div id="root">/i.test(out)) {
      out = out.replace(/<div id="root">/i, `${h1Html}\n    <div id="root">`);
    } else if (/<body[^>]*>/i.test(out)) {
      out = out.replace(/<body[^>]*>/i, (m) => `${m}\n    ${h1Html}`);
    }
  }
  return out;
}

const EVENT_TYPE_LABELS: Record<string, string> = {
  holiday_dance: "Holiday Dance",
  festival: "Festival",
  exchange: "Exchange",
  workshop: "Workshop",
  special_social: "Special Social",
};

function isConcertOnly(e: SpecialEvent): boolean {
  return e.tags?.includes("concert-only") ?? false;
}

function specialEventTypeLabel(e: SpecialEvent): string {
  if (isConcertOnly(e)) return "Concert only";
  return EVENT_TYPE_LABELS[e.eventType] ?? "Special Event";
}

function specialEventTimeParts(e: SpecialEvent): string[] {
  const parts: string[] = [];
  if (e.lessonTime) parts.push(`Lesson ${e.lessonTime}`);
  const spanning = multiDayEventTimeLabel(e);
  if (spanning) {
    parts.push(spanning);
  } else if (e.startTime) {
    if (!e.endTime) parts.push(`Starts ${e.startTime}`);
    else {
      const start = parseClock(e.startTime);
      const end = endClock(e.endTime);
      if (e.endDate && e.endDate > e.date && start && end && end < start) {
        // Opening and closing times are on different days.
        parts.push(`Starts ${e.startTime} · Ends ${e.endTime} on ${formatIsoDateShort(e.endDate)}`);
      } else {
        parts.push(`${isConcertOnly(e) ? "Concert" : "Dance"} ${e.startTime}–${e.endTime}`);
      }
    }
  }
  return parts;
}

function formatIsoDateLong(iso: string): string {
  const parts = iso.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return iso;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  const base = d.toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  if (iso.endsWith("-12-31")) return `${base} — New Year's Eve`;
  return base;
}

function formatIsoDateShort(iso: string): string {
  const parts = iso.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return iso;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  });
}

function renderSpecialEventCard(e: SpecialEvent): string {
  const cSlug = citySlug(e.city, e.state);
  const sSlug = stateSlugFromCode(e.state);
  const ticket = safeHref(e.ticketUrl);
  const website = safeHref(e.website);
  const typeLabel = specialEventTypeLabel(e);
  const datePill = !isConcertOnly(e) && e.tags?.some((t) => /^nye-\d{4}$/.test(t))
    ? `NYE · ${formatIsoDateShort(e.date)}`
    : `${typeLabel} · ${formatIsoDateShort(e.date)}`;
  const styleBadges = (e.styles ?? [])
    .map((s) => `<span class="badge badge-style">${escapeHtml(s)}</span>`)
    .join("");
  const musicLabel =
    e.liveBand
      ? `Live Band: ${e.liveBand}`
      : e.musicType === "live_band"
        ? "Live Band"
        : e.musicType === "both"
          ? "Live Band & DJ"
          : "DJ";
  const timeParts = specialEventTimeParts(e);

  return `      <article class="card">
        <div class="card-head">
          <div>
            <h3 class="card-title"><a href="/events/${escapeHtml(e.id)}">${escapeHtml(e.title)}</a></h3>
            <p class="card-sub">${escapeHtml(e.venueName)} · <a href="/cities/${escapeHtml(cSlug)}">${escapeHtml(e.city)}, ${escapeHtml(e.state)}</a> · <a href="/states/${escapeHtml(sSlug)}">${escapeHtml(stateName(e.state))}</a></p>
          </div>
          <span class="badge badge-event">★ ${escapeHtml(datePill)}</span>
        </div>
        ${styleBadges ? `<div class="tags">${styleBadges}</div>` : ""}
        ${timeParts.length ? `<p class="meta"><strong>Schedule:</strong> ${escapeHtml(timeParts.join(" · "))}</p>` : ""}
        ${e.musicType === null && !e.liveBand ? (e.coverCharge || e.ageLimit ? `<p class="meta">${escapeHtml([e.coverCharge ? `Cover: ${e.coverCharge}` : "", e.ageLimit || ""].filter(Boolean).join(" · "))}</p>` : "") : `<p class="meta"><strong>Music:</strong> ${escapeHtml(musicLabel)}${e.coverCharge ? ` · Cover: ${escapeHtml(e.coverCharge)}` : ""}${e.ageLimit ? ` · ${escapeHtml(e.ageLimit)}` : ""}</p>`}
        <p class="meta"><strong>Organizer:</strong> ${escapeHtml(e.organizer)} · <strong>Address:</strong> ${escapeHtml(e.address)}</p>
        ${e.description ? `<p class="meta">${escapeHtml(e.description)}</p>` : ""}
        <div class="card-foot">
          ${ticket ? `<a href="${escapeHtml(ticket)}" target="_blank" rel="noopener noreferrer">Tickets / RSVP ↗</a>` : ""}
          ${website && website !== ticket ? `<a href="${escapeHtml(website)}" target="_blank" rel="noopener noreferrer">Event Website ↗</a>` : ""}
          <a href="/?view=events&amp;state=${escapeHtml(e.state)}">View on Map</a>
        </div>
      </article>`;
}

// ---- Special event structured data helpers ----

function tzOffsetMinutes(instant: Date, tz: string): number | null {
  try {
    const name = new Intl.DateTimeFormat("en-US", { timeZone: tz, timeZoneName: "longOffset" })
      .formatToParts(instant)
      .find((p) => p.type === "timeZoneName")?.value;
    if (!name) return null;
    if (name === "GMT" || name === "UTC") return 0;
    const m = /^GMT([+-])(\d{1,2})(?::(\d{2}))?$/.exec(name);
    if (!m) return null;
    const mins = Number(m[2]) * 60 + Number(m[3] ?? 0);
    return m[1] === "-" ? -mins : mins;
  } catch {
    return null;
  }
}

function addDaysIso(date: string, days: number): string {
  const [y, m, d] = date.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

/**
 * ISO 8601 date-time with the event's own UTC offset (e.g. 2026-12-31T19:30:00-05:00),
 * or the plain date when the clock time or timezone can't be parsed exactly.
 */
function eventDateTime(date: string, clock: string | null, tz: string | null | undefined): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !clock || !tz) return date;
  const [y, m, d] = date.split("-").map(Number);
  const [hh, mm] = clock.split(":").map(Number);
  const localAsUtc = Date.UTC(y, m - 1, d, hh, mm);
  let off = tzOffsetMinutes(new Date(localAsUtc), tz);
  if (off === null) return date;
  off = tzOffsetMinutes(new Date(localAsUtc - off * 60000), tz) ?? off;
  const sign = off >= 0 ? "+" : "-";
  const abs = Math.abs(off);
  return `${date}T${clock}:00${sign}${String(Math.floor(abs / 60)).padStart(2, "0")}:${String(abs % 60).padStart(2, "0")}`;
}

function specialEventDates(e: SpecialEvent): { startDate: string; endDate: string } {
  const tz = e.timezone || getStateTimeZone(e.state || "TX");
  let start = parseClock(e.startTime);
  // A weekday-prefixed time such as "Fri 7:15 PM" is usable when it matches the start date.
  if (!start && e.startTime && validIsoDate(e.date)) {
    const m = /^(Mon|Tue|Wed|Thu|Fri|Sat|Sun)[a-z]*\s+(.+)$/i.exec(e.startTime.trim());
    if (m) {
      const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"][new Date(e.date + "T00:00:00Z").getUTCDay()];
      if (day.toLowerCase() === m[1].toLowerCase()) start = parseClock(m[2]);
    }
  }
  const startDate = eventDateTime(e.date, start, tz);
  const end = endClock(e.endTime);
  if (!end) {
    if (e.endDate) return { startDate, endDate: e.endDate };
    // Use a time range recorded in the start field itself, when present.
    const range = e.startTime ? /^.+?\s*[–—]\s*(.+)$/.exec(e.startTime) : null;
    const rangeEnd = range ? endClock(range[1]) : null;
    if (rangeEnd && start) return datesWithEnd(e.date, start, rangeEnd, tz);
    return { startDate, endDate: e.date };
  }
  let endDay = e.endDate || e.date;
  // An end time earlier than the start time on a single-day event means it finishes after midnight.
  if (!e.endDate && end < (start ?? "") && start) endDay = addDaysIso(e.date, 1);
  // With no known start, an end shortly after midnight still follows an implied evening event.
  if (!e.endDate && !start && end === "00:00") endDay = addDaysIso(e.date, 1);
  return { startDate, endDate: eventDateTime(endDay, end, tz) };
}

function specialEventJsonLd(e: SpecialEvent, opts: { past: boolean; bands?: Band[] }): Record<string, unknown> {
  const stateCode = (e.state || "TX").toUpperCase();
  const dates = specialEventDates(e);
  const pageUrl = SITE_ORIGIN + "/events/" + e.id;
  const organizerUrl = safeHref(e.website);
  const offers = eventOffer({
    record: e,
    cover: e.coverCharge,
    url: (opts.past ? null : safeHref(e.ticketUrl)) || safeHref(e.website) || pageUrl,
    date: e.date,
    past: opts.past,
    description: e.description,
  });
  const performers = eventPerformers(e.liveBand, opts.bands ?? []);
  const uncertainVenue = /\bTBA\b|to be announced/i.test((e.venueName || "") + " " + (e.address || ""));
  const address = uncertainVenue
    ? postalAddress(null, e.city, stateCode)
    : postalAddress(e.address, e.city, stateCode);
  return {
    "@type": isConcertOnly(e) ? "MusicEvent" : "DanceEvent",
    name: e.title,
    url: pageUrl,
    image: eventImage(e),
    startDate: dates.startDate,
    endDate: dates.endDate,
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    eventStatus: eventStatus(e, e.title),
    location: {
      "@type": "Place",
      name: e.venueName || e.city,
      address,
      ...(!uncertainVenue && typeof e.lat === "number" && typeof e.lng === "number" && Number.isFinite(e.lat) && Number.isFinite(e.lng)
        ? { geo: { "@type": "GeoCoordinates", latitude: e.lat, longitude: e.lng } }
        : {}),
    },
    ...(e.organizer?.trim()
      ? { organizer: { "@type": "Organization", name: e.organizer, ...(organizerUrl ? { url: organizerUrl } : {}) } }
      : {}),
    ...(performers.length === 1 ? { performer: performers[0] } : performers.length > 1 ? { performer: performers } : {}),
    ...(e.description ? { description: e.description } : {}),
    offers,
  };
}


function shortMonthDay(iso: string): string {
  const parts = iso.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return iso;
  return new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

export function eventSeoTitle(e: SpecialEvent, past: boolean): string {
  const stateCode = (e.state || "TX").toUpperCase();
  const place = `${e.city}, ${stateCode}`;
  const candidates = past
    ? [`${e.title} (Past) — ${place}`, `${e.title} — ${place}`, `${e.title} (Past Event)`, e.title]
    : [
        `${e.title} — ${place}`,
        `${e.title} — ${e.city}`,
        `${e.title} | ${place}`,
        e.title,
      ];
  const picked = candidates.find((t) => t.length <= 60);
  if (picked) return picked;
  // Long event names: show the full name (trimmed at a word boundary) rather than a stub plus city.
  return clampWords(e.title, 60);
}

export function renderEventsPageHtml(events: SpecialEvent[], bands: Band[] = []): string {
  const statesSet = new Set(events.map((e) => (e.state || "TX").toUpperCase()));
  const byDate = new Map<string, SpecialEvent[]>();
  for (const e of events) {
    const list = byDate.get(e.date) ?? [];
    list.push(e);
    byDate.set(e.date, list);
  }
  const sortedDates = [...byDate.keys()].sort((a, b) => a.localeCompare(b));
  const stateLinks = [...statesSet]
    .sort((a, b) => stateName(a).localeCompare(stateName(b)))
    .map((code) => `<a class="badge" href="/states/${escapeHtml(stateSlugFromCode(code))}">${escapeHtml(stateName(code))}</a>`)
    .join(" ");

  const sectionsHtml = sortedDates.length
    ? sortedDates
        .map((date) => {
          const dayEvents = byDate.get(date) ?? [];
          return `  <section>
    <h2 class="event-date-heading">
      <span>${escapeHtml(formatIsoDateLong(date))}</span>
      <span class="badge badge-event">${dayEvents.length} ${dayEvents.length === 1 ? "event" : "events"}</span>
    </h2>
    <div class="grid">
${dayEvents.map(renderSpecialEventCard).join("\n")}
    </div>
  </section>`;
        })
        .join("\n")
    : `  <section class="card"><p class="meta">No upcoming special swing dance events listed right now. <a href="/">Explore recurring weekly &amp; monthly dances on the map</a>.</p></section>`;

  // Earliest upcoming NYE season present in the data (tags like `nye-2026`, `nye-2027`, ...).
  const nyeYears = new Set<string>();
  for (const e of events) {
    for (const t of e.tags ?? []) {
      const m = /^nye-(\d{4})$/.exec(t);
      if (m) nyeYears.add(m[1]);
    }
  }
  const nyeYear = [...nyeYears].sort()[0];

  const title = nyeYear
    ? pickTitle([
        `Swing Dance Events & NYE ${nyeYear} Parties — ${events.length} Across the USA`,
        `Swing Dance Events & NYE ${nyeYear} Parties Across the USA`,
      ])
    : pickTitle([
        `Special Swing Dance Events, Festivals & Balls — ${events.length} in the USA`,
        "Special Swing Dance Events, Festivals & Balls Across the USA",
      ]);
  const description = nyeYear
    ? `Browse ${events.length} verified upcoming special swing dance events, New Year's Eve ${nyeYear} swing parties, holiday balls, and festivals across ${statesSet.size} states.`
    : `Browse ${events.length} verified upcoming special swing dance events, holiday balls, festivals, and weekend exchanges across ${statesSet.size} states.`;
  const lead = nyeYear
    ? `Verified one-off holiday swing dances, New Year's Eve ${nyeYear} balls, live-band parties, and weekend exchanges across the USA.`
    : "Verified one-off holiday swing dances, holiday balls, live-band parties, and weekend exchanges across the USA.";

  const eventJsonLdItems = events.map((e, i) => ({
    "@type": "ListItem",
    position: i + 1,
    item: specialEventJsonLd(e, { past: false, bands }),
  }));

  const jsonLd: Record<string, unknown>[] = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "SwingDanceSpot", item: `${SITE_ORIGIN}/` },
        { "@type": "ListItem", position: 2, name: "Special Events", item: `${SITE_ORIGIN}/events` },
      ],
    },
    {
      "@context": "https://schema.org",
      "@type": "CollectionPage",
      name: title,
      description,
      url: `${SITE_ORIGIN}/events`,
      mainEntity: {
        "@type": "ItemList",
        numberOfItems: events.length,
        itemListElement: eventJsonLdItems,
      },
    },
  ];

  const body = `  <nav class="breadcrumb" aria-label="Breadcrumb">
    <a href="/">Home</a> <span>/</span> <span>Special Events</span>
  </nav>
  <section class="hero">
    <span class="badge badge-event">★ Special Events &amp; Holiday Dances</span>
    <h1>Upcoming Special Swing Dance Events</h1>
    <p class="lead">${lead}</p>
    <div class="stat-row">
      <div class="stat"><strong>${events.length}</strong><span>Upcoming events</span></div>
      <div class="stat"><strong>${statesSet.size}</strong><span>States represented</span></div>
      <div class="stat"><strong>${events.filter((e) => e.musicType === "live_band" || e.musicType === "both" || Boolean(e.liveBand)).length}</strong><span>Live band nights</span></div>
    </div>
    <div class="hero-actions" style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap;">
      <a class="btn" href="/?view=events">Explore Events on the Interactive Map</a>
      <a class="btn btn-secondary" href="/states">Browse Recurring Venues by State</a>
    </div>
    ${stateLinks ? `<div class="tags" style="margin-top:14px;">${stateLinks}</div>` : ""}
  </section>
${sectionsHtml}`;

  return renderPageShell({
    title,
    description,
    canonicalPath: "/events",
    jsonLd,
    currentNav: "events",
    body,
  });
}

// ---- Individual special event pages (/events/:id), including past events ----

/**
 * True once a special event is over, using the same cutoff as the upcoming listings
 * (COALESCE(end_date, date) >= date('now', '-1 day')), so an event leaves the listings
 * and shows the "took place" banner at the same moment.
 */
export function isSpecialEventPast(e: Pick<SpecialEvent, "date" | "endDate">, now: Date = new Date()): boolean {
  const cutoff = new Date(now.getTime() - 86_400_000).toISOString().slice(0, 10);
  return (e.endDate || e.date) < cutoff;
}

export interface EventVenueLink {
  id: string;
  name: string;
  city: string;
  state: string;
}

export function renderEventDetailHtml(e: SpecialEvent, opts: { past: boolean; venue: EventVenueLink | null; bands?: Band[]; otherEvents?: SpecialEvent[]; now?: Date }): string {
  const stateCode = (e.state || "TX").toUpperCase();
  const cSlug = citySlug(e.city, stateCode);
  const sSlug = stateSlugFromCode(stateCode);
  const sName = stateName(stateCode);
  const endIso = e.endDate || e.date;
  const dateText =
    e.endDate && e.endDate !== e.date
      ? `${formatIsoDateLong(e.date)} – ${formatIsoDateLong(e.endDate)}`
      : formatIsoDateLong(e.date);
  const bannerDate = e.endDate && e.endDate !== e.date ? formatIsoDateLong(endIso) : formatIsoDateLong(e.date);
  const ticket = safeHref(e.ticketUrl);
  const website = safeHref(e.website);
  const typeLabel = specialEventTypeLabel(e);
  const venueHref = opts.venue
    ? `/cities/${citySlug(opts.venue.city, opts.venue.state)}#venue-${encodeURIComponent(opts.venue.id)}`
    : null;

  const banner = opts.past
    ? `  <aside class="past-event-banner" role="status" data-testid="past-event-banner" style="margin:0 0 18px;padding:16px 18px;border:2px solid #B4531F;border-radius:14px;background:#FBE9DC;color:#3B2A1E;">
    <p style="margin:0 0 8px;font-size:1.15rem;font-weight:700;">This event took place on ${escapeHtml(bannerDate)}.</p>
    <p style="margin:0 0 10px;">Looking for swing dancing in ${escapeHtml(e.city)}? Find recurring weekly &amp; monthly socials here:</p>
    <div class="hero-actions" style="display:flex;gap:10px;flex-wrap:wrap;">
      <a class="btn" href="/cities/${escapeHtml(cSlug)}">${escapeHtml(e.city)} city guide</a>
      <a class="btn btn-secondary" href="/states/${escapeHtml(sSlug)}">${escapeHtml(sName)} state guide</a>
      ${venueHref && opts.venue ? `<a class="btn btn-secondary" href="${escapeHtml(venueHref)}">${escapeHtml(opts.venue.name)} (venue)</a>` : ""}
    </div>
  </aside>`
    : "";

  const styleBadges = (e.styles ?? []).map((st) => `<span class="badge badge-style">${escapeHtml(st)}</span>`).join("");
  const musicLabel = e.liveBand
    ? `Live Band: ${e.liveBand}`
    : e.musicType === "live_band"
      ? "Live Band"
      : e.musicType === "both"
        ? "Live Band & DJ"
        : "DJ";
  const timeParts = specialEventTimeParts(e);

  const title = eventSeoTitle(e, opts.past);
  const shortDate = shortMonthDay(e.date);
  const music = e.liveBand
    ? `live band ${e.liveBand}`
    : e.musicType === "live_band"
      ? "a live band"
      : e.musicType === "both"
        ? "live band & DJ"
        : e.musicType === null
          ? ""
          : "DJ music";
  const lessonBit = e.lessonTime ? `, lesson ${e.lessonTime}` : "";
  const styles = (e.styles ?? []).slice(0, 2);
  const sentences = [
    music ? `${typeLabel} with ${music}${lessonBit}.` : `${typeLabel} event${lessonBit}.`,
    // Shorter fallbacks when the full band name doesn't fit the snippet.
    e.liveBand || e.musicType === "live_band" || e.musicType === "both"
      ? `${typeLabel} with live band${lessonBit}.`
      : music ? `${typeLabel} with ${music}.` : `${typeLabel} event.`,
    styles.length && !isConcertOnly(e) ? `Dance ${joinStyles(styles)}.` : "",
    e.lessonTime ? `Lesson at ${e.lessonTime}.` : "",
    `More swing dancing in ${e.city} & ${sName}.`,
    `More swing dancing in ${e.city}.`,
  ];
  // Very long event names: lead with the date/place so the snippet still says when and where.
  const venueInTitle =
    !!e.venueName &&
    (e.title.toLowerCase().includes(e.venueName.toLowerCase()) ||
      (/ at /.test(e.title) &&
        e.venueName
          .toLowerCase()
          .split(/[^a-z0-9]+/)
          .some((w) => w.length >= 5 && !["dance", "hall", "center", "ballroom", "theatre", "theater"].includes(w) && e.title.toLowerCase().includes(w))));
  const atVenue = e.venueName && !venueInTitle ? ` at ${e.venueName}` : "";
  const full = `${opts.past ? "Past event: " : ""}${e.title}${atVenue}, ${e.city}, ${stateCode}, ${shortDate}.`;
  const description =
    full.length <= 155
      ? buildDescription(full, sentences, 155)
      : buildDescription(
          `${opts.past ? "Past event: " : ""}${shortDate} at ${e.venueName}, ${e.city}, ${stateCode}. ${e.title}.`,
          sentences,
          155,
        );

  const jsonLd: Record<string, unknown>[] = [
    {
      "@context": "https://schema.org",
      "@type": "BreadcrumbList",
      itemListElement: [
        { "@type": "ListItem", position: 1, name: "SwingDanceSpot", item: `${SITE_ORIGIN}/` },
        { "@type": "ListItem", position: 2, name: "Special Events", item: `${SITE_ORIGIN}/events` },
        { "@type": "ListItem", position: 3, name: e.title, item: `${SITE_ORIGIN}/events/${e.id}` },
      ],
    },
    { "@context": "https://schema.org", ...specialEventJsonLd(e, { past: opts.past, bands: opts.bands }) },
  ];

  const body = `  <nav class="breadcrumb" aria-label="Breadcrumb">
    <a href="/">Home</a> <span>/</span> <a href="/events">Special Events</a> <span>/</span> <span>${escapeHtml(e.title)}</span>
  </nav>
${banner}
  <section class="hero">
    <span class="badge badge-event">★ ${escapeHtml(typeLabel)}${opts.past ? " · Past event" : ""}</span>
    <h1>${escapeHtml(e.title)}</h1>
    <p class="lead">${escapeHtml(dateText)} · ${escapeHtml(e.venueName)} · <a href="/cities/${escapeHtml(cSlug)}">${escapeHtml(e.city)}, ${escapeHtml(stateCode)}</a></p>
  </section>
  <article class="card">
    ${styleBadges ? `<div class="tags">${styleBadges}</div>` : ""}
    ${timeParts.length ? `<p class="meta"><strong>Schedule:</strong> ${escapeHtml(timeParts.join(" · "))}</p>` : ""}
    ${e.musicType === null && !e.liveBand ? (e.coverCharge || e.ageLimit ? `<p class="meta">${escapeHtml([e.coverCharge ? `Cover: ${e.coverCharge}` : "", e.ageLimit || ""].filter(Boolean).join(" · "))}</p>` : "") : `<p class="meta"><strong>Music:</strong> ${escapeHtml(musicLabel)}${e.coverCharge ? ` · Cover: ${escapeHtml(e.coverCharge)}` : ""}${e.ageLimit ? ` · ${escapeHtml(e.ageLimit)}` : ""}</p>`}
    <p class="meta"><strong>Organizer:</strong> ${escapeHtml(e.organizer)} · <strong>Address:</strong> ${escapeHtml(e.address)}</p>
    ${(opts.bands ?? []).filter((b) => b.gigs.some((g) => g.specialEventId === e.id)).map((b) => ` <p class="meta"><a href="/cities/${escapeHtml(citySlug(b.city, b.state))}#band-${escapeHtml(encodeURIComponent(b.id))}">About ${escapeHtml(b.name)}</a></p>`).join("")}
    ${e.description ? `<p class="meta">${escapeHtml(e.description)}</p>` : ""}
    <div class="card-foot">
      ${!opts.past && ticket ? `<a href="${escapeHtml(ticket)}" target="_blank" rel="noopener noreferrer">Tickets / RSVP ↗</a>` : ""}
      ${website && website !== ticket ? `<a href="${escapeHtml(website)}" target="_blank" rel="noopener noreferrer">Event Website ↗</a>` : ""}
      <a href="/cities/${escapeHtml(cSlug)}">${escapeHtml(e.city)} swing dancing</a>
      <a href="/states/${escapeHtml(sSlug)}">${escapeHtml(sName)} swing dancing</a>
      ${venueHref && opts.venue ? `<a href="${escapeHtml(venueHref)}">${escapeHtml(opts.venue.name)}</a>` : ""}
      <a href="/events">All upcoming special events</a>
    </div>
    ${renderEventActions(e)}
  </article>
  ${renderNearbyEvents(e, opts.otherEvents ?? [], opts.now)}
  ${renderEventActionsScript()}`;

  return renderPageShell({
    title,
    description,
    canonicalPath: `/events/${e.id}`,
    image: eventImage(e)[0],
    jsonLd,
    currentNav: "events",
    body,
  });
}
