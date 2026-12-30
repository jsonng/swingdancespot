import { CalendarSearch, Clock, MapPin, MapPinned, Plus, RotateCcw, Star, X } from "lucide-react";
import { formatLongDate, formatRange, formatShortDate, type CentralNow } from "../../shared/schedule";
import { activeFilterCount, type FilterState, type Results } from "../lib/filters";
import { distanceMiles, regionByKey } from "../lib/regions";
import { stateName } from "../../shared/states";
import type { SpecialEvent } from "../../shared/types";
import { multiDayEventTimeLabel } from "../../shared/special-event-time";
import type { CommunityActions } from "./Community";
import { VenueCard } from "./VenueCard";
import { eventBadgeLabel, formatEventDateShort } from "./SpecialEventsList";
import { eventFloorLabel } from "../lib/venue-list-events";

interface VenueListProps {
  results: Results;
  filters: FilterState;
  now: CentralNow;
  windowLabel: string;
  /** Friendly time-zone name for the list header (selected state or viewer zone). */
  timeZoneLabel?: string;
  status: "loading" | "ready" | "error";
  error: string | null;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  actions: CommunityActions;
  onClearArea: () => void;
  onClearRegion: () => void;
  onClearFilters: () => void;
  onAnyDay: () => void;
  onRetry: () => void;
  onSubmitDance: () => void;
  /** When set ("Near me"), venues are sorted by distance from this point. */
  nearLocation?: { lat: number; lng: number } | null;
  specialEventsByVenue?: Map<string, SpecialEvent[]>;
  onOpenSpecialEvent?: (event: SpecialEvent) => void;
  /** Matching Special Events shown as their own cards in the Venues list (default-on). */
  specialEventCards?: SpecialEvent[];
  /** Number of matching Special Events shown as badges on listed venue cards. */
  specialEventBadgeCount?: number;
  selectedEventId?: string | null;
  onFocusSpecialEvent?: (event: SpecialEvent) => void;
  onHoverSpecialEvent?: (id: string | null) => void;
}

function regionLabel(filters: FilterState): string {
  if (filters.metro) {
    const st = filters.metroState ?? filters.state;
    return st ? `${filters.metro}, ${st}` : filters.metro;
  }
  if (filters.state) return stateName(filters.state);
  return regionByKey(filters.region).label;
}

function Skeleton() {
  return (
    <div className="space-y-3 p-4" aria-busy="true" aria-label="Loading dances">
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="animate-pulse rounded-2xl border border-line bg-card p-4">
          <div className="h-5 w-32 rounded-full bg-paper-2" />
          <div className="mt-3 h-5 w-3/4 rounded bg-paper-2" />
          <div className="mt-2 h-3.5 w-1/2 rounded bg-paper-2" />
          <div className="mt-4 flex gap-2">
            <div className="h-5 w-20 rounded-full bg-paper-2" />
            <div className="h-5 w-16 rounded-full bg-paper-2" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function VenueList(props: VenueListProps) {
  const { results, filters, now, windowLabel, status } = props;
  const zoneLabel = props.timeZoneLabel ?? "Central Time";
  const dateActive = filters.dateMode !== "any";
  const regionActive = filters.region !== "all" || Boolean(filters.state) || Boolean(filters.metro);
  const label = regionLabel(filters);
  const confirmed = results.listed.filter((r) => r.status === "confirmed");
  const possible = results.listed.filter((r) => r.status === "possible");
  const where = filters.bounds ? "in this map area" : !regionActive ? "across the USA" : `in ${label}`;
  const near = props.nearLocation ?? null;
  const distanceOf = (r: { venue: { lat: number; lng: number } }) =>
    near ? distanceMiles(near.lat, near.lng, r.venue.lat, r.venue.lng) : null;
  const byDistance = <T extends { venue: { lat: number; lng: number } }>(list: T[]) =>
    near ? [...list].sort((a, b) => (distanceOf(a) ?? 0) - (distanceOf(b) ?? 0)) : list;
  const filterCount = activeFilterCount(filters);
  const eventCards = status === "ready" ? (props.specialEventCards ?? []) : [];
  const badgeCount = status === "ready" ? (props.specialEventBadgeCount ?? 0) : 0;
  const specialShown = eventCards.length + badgeCount;
  const specialNote =
    specialShown > 0 ? (
      <>
        {" · "}
        <span className="font-semibold text-[#8A5A00]" data-testid="special-events-note">
          ★ {specialShown} special event{specialShown === 1 ? "" : "s"}
        </span>
      </>
    ) : null;

  const eyebrow = results.window
    ? results.window.from === results.window.to
      ? formatLongDate(results.window.from)
      : formatRange(results.window)
    : `Today is ${formatLongDate(now.date)}`;

  const renderCard = (r: (typeof results.listed)[number]) => (
    <VenueCard
      key={r.venue.id}
      result={r}
      now={now}
      selected={props.selectedId === r.venue.id}
      dateActive={dateActive}
      distanceMiles={distanceOf(r)}
      onSelect={props.onSelect}
      onHover={props.onHover}
      actions={props.actions}
      specialEvents={props.specialEventsByVenue?.get(r.venue.id)}
      onOpenSpecialEvent={props.onOpenSpecialEvent}
    />
  );

  return (
    <div className="flex h-full flex-col" data-testid="venue-list">
      {/* Mobile: one compact summary line */}
      <div
        className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-paper px-4 py-1.5 text-xs font-medium text-ink-3 lg:hidden"
        data-testid="mobile-list-header"
      >
        <p className="flex min-w-0 items-baseline gap-1">
          <span className="min-w-0 truncate">
          <span className="font-semibold text-ink-2" data-testid="mobile-result-count">
            {dateActive ? confirmed.length : results.listed.length}
          </span>{" "}
          {dateActive
            ? `dance${confirmed.length === 1 ? "" : "s"} ${windowLabel}`
            : `swing night${results.listed.length === 1 ? "" : "s"}`}
          {where !== "across the USA" ? ` ${where}` : ""} ·{" "}
          {results.window
            ? results.window.from === results.window.to
              ? formatShortDate(results.window.from)
              : formatRange(results.window)
            : formatShortDate(now.date).replace(" ", ", ")}
          {dateActive && possible.length > 0 ? ` · +${possible.length} select-date` : ""}
          </span>
          {specialNote && <span className="shrink-0 whitespace-nowrap">{specialNote}</span>}
        </p>
        {(filters.bounds || regionActive || filterCount > 0 || filters.query) && (
          <button
            type="button"
            data-testid="mobile-clear-filters"
            onClick={() => {
              props.onClearFilters();
              props.onClearArea();
              props.onClearRegion();
              if (dateActive) props.onAnyDay();
            }}
            className="shrink-0 font-semibold text-ember"
          >
            Clear
          </button>
        )}
      </div>

      <div className="hidden shrink-0 border-b border-line bg-paper px-4 pb-3 pt-4 lg:block lg:px-5">
        <p className="eyebrow">{eyebrow} · {zoneLabel}</p>
        <h2 className="mt-1 font-display text-[26px] font-semibold leading-tight tracking-tight" data-testid="result-heading">
          {dateActive ? (
            <>
              <span data-testid="result-count">{confirmed.length}</span> dance{confirmed.length === 1 ? "" : "s"}{" "}
              {windowLabel}
            </>
          ) : (
            <>
              <span data-testid="result-count">{results.listed.length}</span> swing night
              {results.listed.length === 1 ? "" : "s"}
            </>
          )}
          <span className="font-normal italic text-ink-3"> {where}</span>
        </h2>
        {specialShown > 0 && (
          <p className="mt-1 text-sm text-ink-2" data-testid="special-events-count">
            Plus {specialShown} matching special event{specialShown === 1 ? "" : "s"}
            {badgeCount > 0 && eventCards.length > 0
              ? ` (${badgeCount} on venue cards, ${eventCards.length} listed below)`
              : badgeCount > 0
                ? " (shown on venue cards)"
                : ""}
          </p>
        )}
        {dateActive && possible.length > 0 && (
          <p className="mt-1 text-sm text-ink-2" data-testid="possible-count">
            + {possible.length} more that run on select dates — check their calendars
          </p>
        )}
        {(filters.bounds || regionActive || filterCount > 0 || filters.query) && (
          <div className="mt-2.5 flex flex-wrap gap-1.5">
            {filters.bounds && (
              <button
                type="button"
                onClick={props.onClearArea}
                data-testid="clear-area"
                className="inline-flex items-center gap-1 rounded-full bg-ink px-2.5 py-1 text-xs font-semibold text-white"
              >
                <MapPinned className="size-3.5" />
                Map area
                <X className="size-3.5 opacity-70" />
              </button>
            )}
            {regionActive && !filters.bounds && (
              <button
                type="button"
                onClick={props.onClearRegion}
                className="inline-flex items-center gap-1 rounded-full bg-ember-soft px-2.5 py-1 text-xs font-semibold text-ember"
              >
                {label}
                <X className="size-3.5 opacity-70" />
              </button>
            )}
            {filterCount > 0 && (
              <button
                type="button"
                onClick={props.onClearFilters}
                className="inline-flex items-center gap-1 rounded-full bg-paper-2 px-2.5 py-1 text-xs font-semibold text-ink-2"
              >
                {filterCount} filter{filterCount === 1 ? "" : "s"}
                <X className="size-3.5 opacity-70" />
              </button>
            )}
            {filters.query && (
              <span className="inline-flex items-center rounded-full bg-paper-2 px-2.5 py-1 text-xs font-semibold text-ink-2">
                “{filters.query}”
              </span>
            )}
          </div>
        )}
      </div>

      <div className="scroll-thin min-h-0 flex-1 overflow-y-auto pb-24 md:pb-6">
        {status === "loading" ? (
          <Skeleton />
        ) : status === "error" ? (
          <div className="m-4 rounded-2xl border border-alert/30 bg-alert-soft p-5 text-sm text-alert">
            <p className="font-semibold">Couldn't load dances.</p>
            <p className="mt-1">{props.error}</p>
            <button type="button" onClick={props.onRetry} className="mt-3 rounded-full bg-alert px-4 py-1.5 font-semibold text-white">
              Try again
            </button>
          </div>
        ) : results.listed.length === 0 && eventCards.length === 0 ? (
          <div className="mx-4 mt-6 rounded-3xl border border-dashed border-line-2 bg-card/60 px-6 py-10 text-center" data-testid="empty-state">
            <CalendarSearch className="mx-auto size-8 text-ink-3" />
            <h3 className="mt-3 font-display text-xl font-semibold">No dances match — yet</h3>
            <p className="mx-auto mt-1 max-w-xs text-sm text-ink-2">
              Try widening your dates or filters. Know a night we're missing? Add it for everyone.
            </p>
            <div className="mt-5 flex flex-wrap justify-center gap-2">
              {dateActive && (
                <button type="button" onClick={props.onAnyDay} className="rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white">
                  Show any day
                </button>
              )}
              {(filterCount > 0 || filters.bounds || regionActive) && (
                <button
                  type="button"
                  onClick={() => {
                    props.onClearFilters();
                    props.onClearArea();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line-2 px-4 py-2 text-sm font-semibold"
                >
                  <RotateCcw className="size-3.5" /> Reset filters
                </button>
              )}
              <button
                type="button"
                onClick={props.onSubmitDance}
                className="inline-flex items-center gap-1.5 rounded-full border border-ember/40 px-4 py-2 text-sm font-semibold text-ember"
              >
                <Plus className="size-3.5" /> Submit a Dance
              </button>
            </div>
          </div>
        ) : (
          <div className="space-y-2.5 p-3 lg:space-y-3 lg:p-4 lg:px-5">
            {results.listed.length === 0 && (
              <p className="px-1 text-sm text-ink-2" data-testid="no-venues-note">
                No regular swing nights match — showing matching special events.
              </p>
            )}
            {byDistance(confirmed).map(renderCard)}
            {possible.length > 0 && (
              <>
                <div className="pb-1 pt-4">
                  <h3 className="font-display text-lg font-semibold">
                    {dateActive ? "Possibly dancing" : "Select-date dances"}
                  </h3>
                  <p className="text-xs text-ink-3">
                    These run monthly or on select dates the organizer announces — confirm on their calendar.
                  </p>
                </div>
                {byDistance(possible).map(renderCard)}
              </>
            )}
            {eventCards.length > 0 && (
              <section className="space-y-2.5" data-testid="venue-list-special-events" aria-label="Special Events">
                <div className="pb-1 pt-4">
                  <h3 className="flex items-center gap-1.5 font-display text-lg font-semibold">
                    <Star className="size-4 fill-[#C4820E] text-[#C4820E]" />
                    Special Events
                    <span className="rounded-full bg-mustard-soft px-2 py-0.5 text-[11px] font-bold text-[#7A4F01]">
                      {eventCards.length}
                    </span>
                  </h3>
                  <p className="text-xs text-ink-3">One-off and holiday dances that match your filters, soonest first.</p>
                </div>
                {eventCards.map((ev) => (
                  <SpecialEventListCard
                    key={ev.id}
                    event={ev}
                    selected={props.selectedEventId === ev.id}
                    onFocus={props.onFocusSpecialEvent}
                    onHover={props.onHoverSpecialEvent}
                  />
                ))}
              </section>
            )}
            <div className="rounded-2xl border border-dashed border-line-2 px-4 py-5 text-center text-sm text-ink-2">
              Missing a night?{" "}
              <button type="button" onClick={props.onSubmitDance} className="font-semibold text-ember underline-offset-4 hover:underline">
                Submit a Dance
              </button>{" "}
              and it will appear on the map once it's approved.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function SpecialEventListCard({
  event,
  selected,
  onFocus,
  onHover,
}: {
  event: SpecialEvent;
  selected: boolean;
  onFocus?: (event: SpecialEvent) => void;
  onHover?: (id: string | null) => void;
}) {
  const floor = eventFloorLabel(event);
  const timeStr = [
    event.lessonTime ? `Lesson ${event.lessonTime}` : null,
    multiDayEventTimeLabel(event) ?? (event.startTime ? (event.endTime ? `${event.startTime}–${event.endTime}` : `Starts ${event.startTime}`) : null),
  ]
    .filter(Boolean)
    .join(" · ");
  return (
    <article
      data-testid={`venue-list-event-${event.id}`}
      onMouseEnter={() => onHover?.(event.id)}
      onMouseLeave={() => onHover?.(null)}
      onClick={() => onFocus?.(event)}
      className={`cursor-pointer rounded-2xl border bg-card p-3.5 shadow-[var(--shadow-card)] transition ${
        selected ? "border-[#C4820E] ring-2 ring-mustard/35" : "border-mustard/35 hover:border-[#C4820E]/70"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full border border-mustard/60 bg-mustard-soft px-2.5 py-0.5 text-[11px] font-bold text-[#7A4F01]">
            <Star className="size-3 fill-[#C4820E] text-[#C4820E]" />
            Special Event · {eventBadgeLabel(event)}
          </span>
          {floor && (
            <span
              data-testid="event-floor-badge"
              className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[11px] font-semibold ${
                floor === "Concert only" ? "border-line-2 bg-paper-2 text-ink-2" : "border-emerald-300 bg-emerald-50 text-emerald-800"
              }`}
            >
              {floor}
            </span>
          )}
        </span>
        <span className="text-[11px] font-semibold text-ink-3">
          {event.city}, {event.state}
        </span>
      </div>
      <h4 className="mt-2 font-display text-[17px] font-semibold leading-snug text-ink">
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onFocus?.(event);
          }}
          className="text-left hover:underline"
        >
          {event.title}
        </button>
      </h4>
      <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-ink-2">
        <MapPin className="size-3.5 shrink-0 text-ink-3" />
        <span className="truncate">{event.venueName}</span>
      </p>
      <p className="mt-1.5 flex items-start gap-1.5 text-xs text-ink-2">
        <Clock className="mt-[1px] size-3.5 shrink-0 text-[#B5760A]" />
        <span>
          {formatEventDateShort(event.date)}
          {event.endDate && event.endDate > event.date ? ` – ${formatEventDateShort(event.endDate)}` : ""}
          {timeStr ? ` · ${timeStr}` : ""}
        </span>
      </p>
      <div
        className="mt-3 flex flex-wrap items-center gap-2 border-t border-dashed border-line pt-2.5"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={() => onFocus?.(event)}
          className="inline-flex items-center gap-1 rounded-full border border-mustard/50 bg-card px-3 py-1 text-xs font-semibold text-[#7A4F01] transition hover:border-[#8A5A00] hover:bg-mustard-soft"
        >
          <MapPinned className="size-3" />
          Show on map
        </button>
        <a
          href={`/events/${encodeURIComponent(event.id)}`}
          className="ml-auto inline-flex items-center gap-1 text-xs font-semibold text-[#8A5A00] hover:underline"
        >
          Event details ↗
        </a>
      </div>
    </article>
  );
}
