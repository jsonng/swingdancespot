import { CalendarDays, ExternalLink, MapPin, Music, Star, Ticket, Users, X } from "lucide-react";
import { useMemo } from "react";
import type { Band, BandGig, Venue } from "../../shared/types";
import type { FilterState } from "../lib/filters";
import { cityState, regionByKey } from "../lib/regions";
import { stateName } from "../../shared/states";
import { isCollegeClub } from "../../shared/venue-utils";

export function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "");
}

/** Metro aliases so band records stored as "DFW" match the "Dallas-Fort Worth" venue metro. */
function bandMetroKey(value: string): string {
  const v = value.toLowerCase().replace(/[’']/g, "").trim();
  if (/^(dfw|dallas|fort worth|dallas[- ]fort worth|dallas\/fort worth)$/.test(v)) return "dfw";
  return v;
}

/**
 * College Scene band detection. A band counts when it is itself a college / university
 * ensemble, judged from bio phrasing such as "based at Mesa Community College",
 * "jazz band at Rose State College" or "University of Nebraska Omaha jazz ensemble".
 * Loose mentions (faculty members, directors who teach) deliberately do not count.
 */
const COLLEGE_BAND_PATTERNS = [
  /\b(based|in residence) at [^.|]{0,40}\b(college|university)\b/i,
  /\b(band|ensemble|orchestra) (at|of) [^.|]{0,40}\b(college|university)\b/i,
  /\buniversity of [^.|]{0,40}\b(jazz |swing )?(band|ensemble|orchestra)\b/i,
  /\b(college|university) (jazz |swing )?(band|ensemble|orchestra)\b/i,
];

export function isCollegeSceneBand(band: Pick<Band, "name" | "bio">): boolean {
  const text = `${band.name} | ${band.bio ?? ""}`;
  return COLLEGE_BAND_PATTERNS.some((p) => p.test(text));
}

/** Gig venue names that place the gig on a college / university campus ("College Station" is a city, not a campus). */
const CAMPUS_GIG_PATTERN = /\b(college|university|campus)\b(?! station)/i;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

interface CollegeSceneMatcher {
  venueIds: Set<string>;
  organizerPatterns: RegExp[];
}

function buildCollegeSceneMatcher(venues: Venue[]): CollegeSceneMatcher {
  const collegeVenues = venues.filter(isCollegeClub);
  // Organizer names (text before any parenthetical) let unlinked gigs such as
  // "Wesley Foundation Great Hall (Bubble City Swing Holiday Live Band Dance)" match.
  const organizers = new Set(
    collegeVenues.map((v) => (v.organizer ?? "").split(" (")[0].trim()).filter((o) => o.length >= 6),
  );
  return {
    venueIds: new Set(collegeVenues.map((v) => v.id)),
    organizerPatterns: [...organizers].map((o) => new RegExp(`\\b${escapeRegExp(o)}\\b`, "i")),
  };
}

function bandInCollegeScene(band: Band, m: CollegeSceneMatcher): boolean {
  if (isCollegeSceneBand(band)) return true;
  return band.gigs.some(
    (g) =>
      (g.venueId && m.venueIds.has(g.venueId)) ||
      CAMPUS_GIG_PATTERN.test(g.venueName ?? "") ||
      m.organizerPatterns.some((p) => p.test(g.venueName ?? "")),
  );
}

/** Bands tab filtering: shared search box, metro pills and dance-style filter. */
export function filterBands(bands: Band[], filters: FilterState, venues: Venue[] = []): Band[] {
  // College Scene toggle: keep college bands and bands with a gig at a college-scene venue or on campus.
  const collegeScene = filters.college ? buildCollegeSceneMatcher(venues) : null;
  const terms = normalizeText(filters.query).split(/\s+/).filter(Boolean);
  return bands.filter((band) => {
    if (filters.region !== "all" && filters.region !== "college" && !regionByKey(filters.region).match({ metro: band.metro } as never)) return false;
    const bandState = (band.state || "TX").toUpperCase();
    if (filters.state && bandState !== filters.state) return false;
    if (filters.metro) {
      const st = filters.metroState ?? filters.state;
      if (bandMetroKey(band.metro) !== bandMetroKey(filters.metro) || (st && bandState !== st)) return false;
    }
    if (filters.styles.length && !filters.styles.some((s) => band.styles.includes(s))) return false;
    if (collegeScene && !bandInCollegeScene(band, collegeScene)) return false;
    if (terms.length) {
      const text = normalizeText(
        [
          band.name,
          band.city,
          band.metro,
          band.subgenre,
          band.bio ?? "",
          band.styles.join(" "),
          band.members.join(" "),
          band.gigs.map((g) => `${g.venueName} ${g.city}`).join(" "),
        ].join(" | "),
      );
      if (!terms.every((t) => text.includes(t))) return false;
    }
    return true;
  });
}

export type BrowseView = "venues" | "bands" | "events";

export function ViewToggle({
  view,
  venueCount,
  bandCount,
  eventCount = 0,
  onChange,
}: {
  view: BrowseView;
  venueCount: number;
  bandCount: number;
  eventCount?: number;
  onChange: (view: BrowseView) => void;
}) {
  return (
    <div className="hidden shrink-0 items-center gap-2 border-b border-line bg-paper px-4 py-2 lg:flex lg:px-5" role="tablist" aria-label="Browse venues, bands, or special events">
      {(
        [
          ["venues", "Venues", venueCount],
          ["bands", "Bands", bandCount],
          ["events", "Special Events", eventCount],
        ] as const
      ).map(([key, label, count]) => {
        const isEvents = key === "events";
        const active = view === key;
        const btnClass = isEvents
          ? active
            ? "border-[#A66E08] bg-[#C4820E] text-white shadow-xs"
            : "border-mustard/60 bg-mustard-soft/85 text-[#7A4F01] hover:border-[#C4820E] hover:bg-mustard-soft"
          : active
            ? "border-ink bg-ink text-white"
            : "border-line-2 bg-card text-ink-2 hover:border-ink-3 hover:text-ink";
        const badgeClass = isEvents
          ? active
            ? "bg-white/25 text-white"
            : "bg-[#C4820E]/15 text-[#7A4F01]"
          : active
            ? "bg-white/20"
            : "bg-paper-2";
        return (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={active}
            data-testid={`view-${key}`}
            onClick={() => onChange(key)}
            className={`inline-flex items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-[13px] font-semibold transition ${btnClass}`}
          >
            {key === "bands" && <Music className="size-3.5" />}
            {isEvents && <Star className={`size-3.5 ${active ? "fill-white text-white" : "fill-[#C4820E] text-[#C4820E]"}`} />}
            {label}
            <span className={`rounded-full px-1.5 text-[11px] font-bold ${badgeClass}`}>{count}</span>
          </button>
        );
      })}
    </div>
  );
}

function GigRow({ gig, venues, onOpenVenue }: { gig: BandGig; venues: Venue[]; onOpenVenue: (id: string) => void }) {
  const linked = gig.venueId ? venues.find((v) => v.id === gig.venueId) : undefined;
  return (
    <li className="rounded-xl border border-line bg-paper/60 px-3 py-2" data-testid="band-gig">
      <div className="flex items-start gap-1.5 text-sm">
        <MapPin className="mt-0.5 size-3.5 shrink-0 text-ember" />
        {linked ? (
          <button
            type="button"
            onClick={() => onOpenVenue(linked.id)}
            data-testid="gig-venue-link"
            className="text-left font-semibold text-ocean underline-offset-2 hover:underline"
          >
            {gig.venueName}
          </button>
        ) : (
          <span className="font-semibold text-ink">
            {gig.venueName} <span className="font-normal text-ink-3">· {gig.city}</span>
            <span className="ml-1 rounded-full bg-paper-2 px-1.5 py-0.5 text-[10px] font-medium text-ink-3">not on map yet</span>
          </span>
        )}
      </div>
      <p className="mt-1 flex items-start gap-1.5 text-[13px] text-ink-2">
        <CalendarDays className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
        <span>{gig.scheduleText}</span>
      </p>
      {gig.cover && (
        <p className="mt-0.5 flex items-start gap-1.5 text-xs text-ink-2">
          <Ticket className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
          <span>{gig.cover}</span>
        </p>
      )}
      {gig.notes && <p className="mt-1 text-xs leading-relaxed text-ink-3">{gig.notes}</p>}
    </li>
  );
}

export function BandCard({
  band,
  venues,
  active,
  onOpenVenue,
  onFilterByBand,
}: {
  band: Band;
  venues: Venue[];
  active: boolean;
  onOpenVenue: (id: string) => void;
  onFilterByBand: (bandId: string) => void;
}) {
  const linkedCount = new Set(band.gigs.filter((g) => g.venueId && venues.some((v) => v.id === g.venueId)).map((g) => g.venueId)).size;
  return (
    <article className="rounded-2xl border border-line bg-card p-4 shadow-[var(--shadow-card)]" data-testid="band-card" data-band-id={band.id}>
      <div className="flex flex-wrap items-center gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full bg-plum-soft px-2 py-0.5 text-[11px] font-semibold text-plum">
          <Music className="size-3" />
          {band.subgenre}
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-paper-2 px-2 py-0.5 text-[11px] font-semibold text-ink-2">
          <MapPin className="size-3" />
          {cityState(band.city, band.state)}
          {band.metro !== band.city ? ` · ${band.metro}` : ""}
        </span>
      </div>
      <h3 className="mt-2 font-display text-[20px] font-semibold leading-snug tracking-tight text-ink">{band.name}</h3>
      {band.bio && <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">{band.bio}</p>}
      {band.styles.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1">
          {band.styles.map((s) => (
            <span key={s} className="rounded-full border border-line-2 px-2 py-0.5 text-[11px] font-medium text-ink-2">
              {s}
            </span>
          ))}
        </div>
      )}
      {band.members.length > 0 && (
        <p className="mt-2 flex items-start gap-1.5 text-xs text-ink-2">
          <Users className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
          <span>{band.members.join(" · ")}</span>
        </p>
      )}
      {(band.website || band.instagram) && (
        <p className="mt-2 flex flex-wrap gap-3 text-xs font-semibold">
          {band.website && (
            <a href={band.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-ocean hover:underline">
              Website <ExternalLink className="size-3" />
            </a>
          )}
          {band.instagram && (
            <a href={band.instagram} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-ocean hover:underline">
              Instagram <ExternalLink className="size-3" />
            </a>
          )}
        </p>
      )}
      <p className="eyebrow mt-3 mb-1.5">Where they play</p>
      <ul className="space-y-1.5">
        {band.gigs.map((gig, i) => (
          <GigRow key={i} gig={gig} venues={venues} onOpenVenue={onOpenVenue} />
        ))}
      </ul>
      {linkedCount > 0 && (
        <button
          type="button"
          onClick={() => onFilterByBand(band.id)}
          data-testid="filter-by-band"
          className={`mt-3 inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
            active ? "border-ember bg-ember text-white" : "border-line-2 text-ink-2 hover:border-ink hover:text-ink"
          }`}
        >
          <MapPin className="size-3.5" />
          {active ? "Showing on map" : "Filter map by band"}
          <span className="opacity-75">· {linkedCount} venue{linkedCount === 1 ? "" : "s"}</span>
        </button>
      )}
    </article>
  );
}

interface BandListProps {
  bands: Band[];
  venues: Venue[];
  filters: FilterState;
  status: "loading" | "ready" | "error";
  activeBandId: string | null;
  onOpenVenue: (id: string) => void;
  onFilterByBand: (bandId: string) => void;
  onClearFilters: () => void;
}

export function BandList({ bands, venues, filters, status, activeBandId, onOpenVenue, onFilterByBand, onClearFilters }: BandListProps) {
  const shown = useMemo(() => filterBands(bands, filters, venues), [bands, filters, venues]);
  const where = filters.metro
    ? `in ${filters.metro}${(filters.metroState ?? filters.state) ? `, ${filters.metroState ?? filters.state}` : ""}`
    : filters.state
      ? `in ${stateName(filters.state)}`
      : "across the USA";
  return (
    <div className="flex min-h-0 flex-1 flex-col" data-testid="band-list">
      <div
        className="flex shrink-0 items-center justify-between border-b border-line bg-paper px-4 py-1.5 text-xs font-medium text-ink-3 lg:hidden"
        data-testid="mobile-band-header"
      >
        <p>
          <span className="font-semibold text-ink-2">{shown.length}</span> swing band{shown.length === 1 ? "" : "s"} {where}
        </p>
      </div>
      <div className="hidden shrink-0 border-b border-line bg-paper px-4 pb-3 pt-3 lg:block lg:px-5">
        <p className="eyebrow">Swing bands across the USA · verified Dec 2026</p>
        <h2 className="mt-1 font-display text-[26px] font-semibold leading-tight tracking-tight" data-testid="band-heading">
          <span data-testid="band-count">{shown.length}</span> swing band{shown.length === 1 ? "" : "s"}
          <span className="font-normal italic text-ink-3"> {where}</span>
        </h2>
        {filters.college && (
          <p className="mt-1 text-xs text-ink-3" data-testid="band-college-note">
            College Scene only — showing college bands and bands that play on campus or at college dances.
          </p>
        )}
        {filters.query && (
          <span className="mt-2 inline-flex items-center rounded-full bg-paper-2 px-2.5 py-1 text-xs font-semibold text-ink-2">
            “{filters.query}”
          </span>
        )}
      </div>
      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto pb-24 md:pb-6">
        {status === "loading" && bands.length === 0 ? (
          <p className="p-5 text-sm text-ink-3">Loading bands…</p>
        ) : shown.length === 0 ? (
          <div className="p-6 text-center text-sm text-ink-2">
            <p>{filters.college ? "No college-scene swing bands match." : "No swing bands match."}</p>
            <button type="button" onClick={onClearFilters} className="mt-2 inline-flex items-center gap-1 font-semibold text-ember hover:underline">
              <X className="size-3.5" /> Clear search & filters
            </button>
          </div>
        ) : (
          <div className="space-y-3 p-3 lg:p-4">{shown.map((band) => (
            <BandCard
              key={band.id}
              band={band}
              venues={venues}
              active={activeBandId === band.id}
              onOpenVenue={onOpenVenue}
              onFilterByBand={onFilterByBand}
            />
          ))}</div>
        )}
      </div>
    </div>
  );
}
