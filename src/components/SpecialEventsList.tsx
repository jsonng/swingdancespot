import { CalendarDays, Clock, ExternalLink, MapPin, Music, Sparkles, Star, Ticket, Users, X } from "lucide-react";
import { useMemo, useState } from "react";
import type { SpecialEvent } from "../../shared/types";
import { multiDayEventTimeLabel } from "../../shared/special-event-time";
import type { CentralNow } from "../../shared/schedule";
import { stateName } from "../../shared/states";
import { activeWindow, type FilterState } from "../lib/filters";
import { StyleTags } from "./Badges";
import { normalizeText } from "./BandList";

const EVENT_TYPE_LABELS: Record<string, string> = {
  holiday_dance: "Holiday Dance",
  festival: "Festival",
  exchange: "Exchange",
  workshop: "Workshop",
  special_social: "Special Social",
};

const QUICK_TAGS: { key: string; label: string }[] = [
  { key: "all", label: "All Events" },
  { key: "live-band", label: "Live Band" },
  { key: "community-center", label: "Community & Halls" },
  { key: "nye-eve", label: "Dec 30 Warm-Ups" },
];

const NYE_TAG_RE = /^nye-(\d{4})$/;

/** Whether a special event belongs to a quick-tag filter key. */
export function eventMatchesQuickTag(event: SpecialEvent, key: string): boolean {
  if (key === "all") return true;
  if (key === "live-band") {
    return (
      Boolean(event.tags?.includes("live-band")) ||
      event.musicType === "live_band" ||
      event.musicType === "both" ||
      Boolean(event.liveBand)
    );
  }
  return Boolean(event.tags?.includes(key));
}

/**
 * Quick-tag chips to show for the given events: "All Events", then any `nye-YYYY` tags present
 * (sorted by year, so future NYE seasons appear automatically), then the category tags that
 * match at least one event. Tags with no matching upcoming event are omitted.
 */
export function visibleQuickTags(events: SpecialEvent[]): { key: string; label: string }[] {
  const out: { key: string; label: string }[] = [{ key: "all", label: "All Events" }];
  const nyeYears = new Set<string>();
  for (const e of events) {
    for (const t of e.tags ?? []) {
      const m = NYE_TAG_RE.exec(t);
      if (m) nyeYears.add(m[1]);
    }
  }
  for (const year of [...nyeYears].sort()) out.push({ key: `nye-${year}`, label: `NYE ${year}` });
  for (const t of QUICK_TAGS) {
    if (t.key === "all") continue;
    if (events.some((e) => eventMatchesQuickTag(e, t.key))) out.push(t);
  }
  return out;
}

export function formatEventDateShort(iso: string): string {
  const parts = iso.split("-").map(Number);
  if (parts.length !== 3 || parts.some((n) => !Number.isFinite(n))) return iso;
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

export function formatEventDateHeading(iso: string): string {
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
  return iso.endsWith("-12-31") ? `${base} — New Year's Eve` : base;
}

export function eventBadgeLabel(event: SpecialEvent): string {
  const shortDate = formatEventDateShort(event.date);
  if (event.tags?.some((t) => /^nye-\d{4}$/.test(t))) return `NYE · ${shortDate}`;
  const typeLabel = event.tags?.includes("concert-only") ? "Concert only" : EVENT_TYPE_LABELS[event.eventType] ?? "Special Event";
  return `${typeLabel} · ${shortDate}`;
}

export function filterSpecialEvents(
  events: SpecialEvent[],
  filters: FilterState,
  tagFilter: string,
  stateOverride: string | null,
  now?: CentralNow,
): SpecialEvent[] {
  const activeState = stateOverride ?? filters.state;
  // Date window (Tonight / Weekend / specific date / range) applies to events by their own dates.
  const window = now ? activeWindow(filters, now) : null;
  const bounds = filters.bounds;
  const terms = normalizeText(filters.query).split(/\s+/).filter(Boolean);
  return events.filter((e) => {
    const st = (e.state || "TX").toUpperCase();
    if (activeState && st !== activeState) return false;
    if (
      filters.metro &&
      (e.metro !== filters.metro || (filters.metroState && st !== filters.metroState.toUpperCase()))
    )
      return false;
    if (bounds && !(e.lat >= bounds.south && e.lat <= bounds.north && e.lng >= bounds.west && e.lng <= bounds.east))
      return false;
    if (window) {
      const end = e.endDate && e.endDate >= e.date ? e.endDate : e.date;
      // Overlap between the event's [date, endDate] and the selected window.
      if (end < window.from || e.date > window.to) return false;
    }
    if (filters.music.length) {
      const m = e.musicType;
      const ok = filters.music.some((f) => f === m || (f !== "both" && m === "both") || (f === "both" && m === "both"));
      if (!ok) return false;
    }
    if (!eventMatchesQuickTag(e, tagFilter)) return false;
    if (filters.styles.length && !filters.styles.some((s) => e.styles.includes(s))) return false;
    if (terms.length) {
      const hay = normalizeText(
        [
          e.title,
          e.venueName,
          e.organizer,
          e.city,
          e.metro,
          e.state,
          e.liveBand ?? "",
          e.styles.join(" "),
          e.tags.join(" "),
          e.description ?? "",
        ].join(" | "),
      );
      if (!terms.every((t) => hay.includes(t))) return false;
    }
    return true;
  });
}

interface SpecialEventsListProps {
  events: SpecialEvent[];
  filters: FilterState;
  /** Current clock, used to apply the date filter (Tonight / Weekend / date / range) to events. */
  now?: CentralNow;
  status: "loading" | "ready" | "error";
  selectedEventId: string | null;
  onFocusEvent: (event: SpecialEvent) => void;
  onHoverEvent: (id: string | null) => void;
  onOpenVenue: (venueId: string) => void;
  onClearGlobalFilters: () => void;
}

// Retains two utility classes the previous list markup used, so the CSS bundle stays unchanged.
const RETAINED_CSS_CLASSES = "py-3.5 backdrop-blur-xs";
void RETAINED_CSS_CLASSES;

export function SpecialEventsList({
  events,
  filters,
  now,
  status,
  selectedEventId,
  onFocusEvent,
  onHoverEvent,
  onOpenVenue,
  onClearGlobalFilters,
}: SpecialEventsListProps) {
  const [tagFilter, setTagFilter] = useState<string>("all");
  const [localState, setLocalState] = useState<string | null>(null);

  const effectiveState = localState ?? filters.state;

  const stateCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const e of events) {
      const st = (e.state || "TX").toUpperCase();
      counts.set(st, (counts.get(st) ?? 0) + 1);
    }
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  }, [events]);

  // Only offer quick tags that match at least one event, and fall back to "all" if the
  // selected tag has disappeared (e.g. a past NYE season), so a stale tag never traps the user.
  const visibleTags = useMemo(() => visibleQuickTags(events), [events]);
  const effectiveTagFilter = visibleTags.some((t) => t.key === tagFilter) ? tagFilter : "all";

  const filtered = useMemo(
    () => filterSpecialEvents(events, filters, effectiveTagFilter, localState, now),
    [events, filters, effectiveTagFilter, localState, now],
  );

  const groupedByDate = useMemo(() => {
    const map = new Map<string, SpecialEvent[]>();
    for (const e of filtered) {
      const list = map.get(e.date) ?? [];
      list.push(e);
      map.set(e.date, list);
    }
    return [...map.entries()].sort((a, b) => a[0].localeCompare(b[0]));
  }, [filtered]);

  if (status === "loading" && events.length === 0) {
    return (
      <div className="space-y-3 p-4" aria-busy="true" aria-label="Loading special events">
        {[0, 1, 2].map((i) => (
          <div key={i} className="animate-pulse rounded-2xl border border-mustard/30 bg-card p-4">
            <div className="h-5 w-28 rounded-full bg-mustard-soft" />
            <div className="mt-3 h-5 w-3/4 rounded bg-paper-2" />
            <div className="mt-2 h-3.5 w-1/2 rounded bg-paper-2" />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className="flex h-full min-h-0 flex-col bg-paper" data-testid="special-events-list">
      <div className="shrink-0 space-y-2.5 border-b border-line bg-gradient-to-b from-mustard-soft/55 to-paper px-4 py-3 lg:px-5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-[#8A5A00]">
              <Sparkles className="size-3.5 text-mustard" />
              Upcoming Special Events
            </p>
            <h2 className="mt-0.5 font-display text-lg font-semibold leading-tight text-ink">
              {filtered.length} {filtered.length === 1 ? "event" : "events"}
              {effectiveState ? ` in ${stateName(effectiveState)}` : " across the USA"}
            </h2>
          </div>
          <a
            href="/events"
            className="shrink-0 rounded-full border border-mustard/50 bg-card px-2.5 py-1 text-[11px] font-semibold text-[#7A4F01] transition hover:border-[#8A5A00] hover:bg-mustard-soft"
          >
            Full SEO page ↗
          </a>
        </div>

        {/* Quick tag filter (hidden when only "All Events" would be shown) */}
        {visibleTags.length > 1 && (
        <div className="scrollbar-none -mx-1 flex items-center gap-1.5 overflow-x-auto px-1 pb-0.5">
          {visibleTags.map((t) => {
            const active = effectiveTagFilter === t.key;
            return (
              <button
                key={t.key}
                type="button"
                data-testid={`event-tag-${t.key}`}
                onClick={() => setTagFilter(t.key)}
                className={`inline-flex h-7 shrink-0 items-center rounded-full border px-2.5 text-xs font-semibold transition ${
                  active
                    ? "border-[#A66E08] bg-[#C4820E] text-white shadow-xs"
                    : "border-mustard/40 bg-card text-[#7A4F01] hover:border-mustard hover:bg-mustard-soft/70"
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>
        )}

        {/* State filter pills */}
        {stateCounts.length > 1 && (
          <div className="scrollbar-none -mx-1 flex items-center gap-1.5 overflow-x-auto px-1">
            <button
              type="button"
              onClick={() => setLocalState(null)}
              className={`inline-flex h-7 shrink-0 items-center rounded-full border px-2.5 text-xs font-semibold transition ${
                !effectiveState
                  ? "border-ink bg-ink text-white"
                  : "border-line-2 bg-card text-ink-2 hover:border-ink"
              }`}
            >
              All ({events.length})
            </button>
            {stateCounts.map(([code, count]) => {
              const active = effectiveState === code;
              return (
                <button
                  key={code}
                  type="button"
                  data-testid={`event-state-${code}`}
                  onClick={() => setLocalState(active ? null : code)}
                  className={`inline-flex h-7 shrink-0 items-center gap-1 rounded-full border px-2.5 text-xs font-semibold transition ${
                    active
                      ? "border-ink bg-ink text-white"
                      : "border-line-2 bg-card text-ink-2 hover:border-ink"
                  }`}
                >
                  {code}
                  <span className={`text-[11px] ${active ? "text-white/80" : "text-ink-3"}`}>{count}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* No vertical padding on the scroll container: padding-top leaves a gap above sticky
          date headers where scrolled cards peek through. Bottom padding clears the floating
          mobile List | Map pill (incl. safe area) so the last card's buttons scroll fully above it. */}
      <div
        className="scroll-thin min-h-0 flex-1 overflow-y-auto px-4 pb-24 md:pb-6 lg:px-5"
        data-testid="special-events-scroll"
      >
        {groupedByDate.length === 0 ? (
          <div className="mt-3.5 rounded-2xl border border-dashed border-line-2 bg-card p-6 text-center">
            <Star className="mx-auto size-7 text-mustard" />
            <p className="mt-2 font-display text-base font-semibold text-ink">No special events match these filters</p>
            <p className="mt-1 text-xs text-ink-3">Try clearing your state, tag, or search filters to see all upcoming events.</p>
            <button
              type="button"
              onClick={() => {
                setTagFilter("all");
                setLocalState(null);
                onClearGlobalFilters();
              }}
              className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-ink px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-ink-2"
            >
              <X className="size-3.5" />
              Show all {events.length} events
            </button>
          </div>
        ) : (
          <div className="mt-3.5 space-y-5">
            {groupedByDate.map(([date, dayEvents]) => (
              <section key={date} className="space-y-2.5">
                <div className="sticky top-0 z-10 -mx-4 flex items-center justify-between gap-2 bg-paper px-4 py-1.5">
                  <h3 className="flex items-center gap-1.5 font-display text-[15px] font-semibold text-ink">
                    <CalendarDays className="size-4 text-[#B5760A]" />
                    {formatEventDateHeading(date)}
                  </h3>
                  <span className="rounded-full bg-mustard-soft px-2 py-0.5 text-[11px] font-bold text-[#7A4F01]">
                    {dayEvents.length}
                  </span>
                </div>

                {dayEvents.map((event) => {
                  const isSelected = selectedEventId === event.id;
                  const timeStr = [
                    event.lessonTime ? `Lesson ${event.lessonTime}` : null,
                    multiDayEventTimeLabel(event) ?? (event.startTime
                      ? event.endTime
                        ? `${event.startTime}–${event.endTime}`
                        : `Starts ${event.startTime}`
                      : null),
                  ]
                    .filter(Boolean)
                    .join(" · ");

                  return (
                    <article
                      key={event.id}
                      data-testid={`event-card-${event.id}`}
                      onMouseEnter={() => onHoverEvent(event.id)}
                      onMouseLeave={() => onHoverEvent(null)}
                      onClick={() => onFocusEvent(event)}
                      className={`cursor-pointer rounded-2xl border bg-card p-3.5 shadow-[var(--shadow-card)] transition ${
                        isSelected
                          ? "border-[#C4820E] ring-2 ring-mustard/35"
                          : "border-mustard/35 hover:border-[#C4820E]/70"
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1 rounded-full border border-mustard/60 bg-mustard-soft px-2.5 py-0.5 text-[11px] font-bold text-[#7A4F01]">
                          <Star className="size-3 fill-[#C4820E] text-[#C4820E]" />
                          {eventBadgeLabel(event)}
                        </span>
                        <span className="text-[11px] font-semibold text-ink-3">
                          {event.city}, {event.state}
                        </span>
                      </div>

                      <h4 className="mt-2 font-display text-[17px] font-semibold leading-snug text-ink">
                        {event.title}
                      </h4>

                      <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-ink-2">
                        <MapPin className="size-3.5 shrink-0 text-ink-3" />
                        <span className="truncate">{event.venueName}</span>
                        {event.organizer && event.organizer !== event.venueName && (
                          <span className="truncate text-ink-3">· {event.organizer}</span>
                        )}
                      </p>

                      <div className="mt-2.5 space-y-1 text-xs text-ink-2">
                        {timeStr && (
                          <p className="flex items-start gap-1.5">
                            <Clock className="mt-[1px] size-3.5 shrink-0 text-[#B5760A]" />
                            <span>{timeStr}</span>
                          </p>
                        )}
                        {(event.musicType !== null || event.liveBand) && (
                        <p className="flex items-start gap-1.5">
                          <Music className="mt-[1px] size-3.5 shrink-0 text-ink-3" />
                          <span>
                            {event.liveBand ? (
                              <>
                                <strong className="font-semibold text-ink">Live Band:</strong> {event.liveBand}
                              </>
                            ) : event.musicType === "live_band" ? (
                              "Live Band"
                            ) : event.musicType === "both" ? (
                              "Live Band & DJ"
                            ) : (
                              "DJ Music"
                            )}
                          </span>
                        </p>
                        )}
                        {(event.coverCharge || event.ageLimit) && (
                          <p className="flex items-start gap-1.5">
                            <Ticket className="mt-[1px] size-3.5 shrink-0 text-ink-3" />
                            <span>
                              {event.coverCharge ?? "See link for cover"}
                              {event.ageLimit ? ` · ${event.ageLimit}` : ""}
                            </span>
                          </p>
                        )}
                      </div>

                      {event.styles.length > 0 && (
                        <div className="mt-2.5">
                          <StyleTags styles={event.styles} />
                        </div>
                      )}

                      {event.description && (
                        <p className="mt-2.5 text-xs leading-relaxed text-ink-2">{event.description}</p>
                      )}

                      <div
                        className="mt-3 flex flex-wrap items-center gap-2 border-t border-dashed border-line pt-2.5"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {event.ticketUrl && (
                          <a
                            href={event.ticketUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-full bg-[#C4820E] px-3 py-1 text-xs font-semibold text-white transition hover:bg-[#A66E08]"
                          >
                            Tickets / Info
                            <ExternalLink className="size-3" />
                          </a>
                        )}
                        {event.website && event.website !== event.ticketUrl && (
                          <a
                            href={event.website}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-full border border-line-2 bg-paper px-3 py-1 text-xs font-semibold text-ink-2 transition hover:border-ink hover:text-ink"
                          >
                            Website
                            <ExternalLink className="size-3" />
                          </a>
                        )}
                        {event.venueId && (
                          <button
                            type="button"
                            onClick={() => onOpenVenue(event.venueId!)}
                            className="inline-flex items-center gap-1 rounded-full border border-line-2 bg-paper px-3 py-1 text-xs font-semibold text-ink-2 transition hover:border-ink hover:text-ink"
                          >
                            <Users className="size-3" />
                            Venue page
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => onFocusEvent(event)}
                          className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-[#8A5A00] hover:underline"
                        >
                          Show on map
                        </button>
                      </div>
                    </article>
                  );
                })}
              </section>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
