import { ChevronDown, Loader2, LocateFixed, Music, Star, X } from "lucide-react";
import type { RegionsResponse } from "../../shared/types";
import type { FilterState } from "../lib/filters";
import { metroShortName, statesAlphabetical } from "../lib/regions";
import { CitySelect } from "./CitySelect";

interface MobileQuickStripProps {
  filters: FilterState;
  onChange: (patch: Partial<FilterState>) => void;
  regions: RegionsResponse;
  onState: (state: string | null) => void;
  onMetro: (metro: { name: string; state: string } | null) => void;
  onCity: (city: { name: string; state: string } | null) => void;
  onNearMe: () => void;
  nearMeStatus: "idle" | "locating" | "active";
  view: "venues" | "bands" | "events";
  venueCount: number;
  bandCount: number;
  eventCount?: number;
  onView: (view: "venues" | "bands" | "events") => void;
  /** Clears the filters that live only in the drawer (metro, style, music, size, specific date, map area). */
  onClearDrawerFilters: () => void;
  drawerSummary: string | null;
}

function pill(active: boolean): string {
  return `inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 text-[13px] font-semibold transition ${
    active ? "border-ink bg-ink text-white" : "border-line-2 bg-card text-ink-2"
  }`;
}

/** One slim horizontally scrolling strip of quick toggles for screens < 1024px. */
export function MobileQuickStrip(p: MobileQuickStripProps) {
  const { filters, nearMeStatus } = p;
  const areaActive = Boolean(filters.bounds);
  const stateActive = Boolean(filters.state) && !areaActive;
  const stateLabel = filters.state
    ? (p.regions.states.find((s) => s.code === filters.state)?.name ?? filters.state)
    : `All USA (${p.regions.totalVenues})`;
  return (
    <div
      className="scrollbar-none flex items-center gap-1.5 overflow-x-auto px-4 py-2 lg:hidden"
      data-testid="mobile-quick-strip"
    >
      <label className="relative inline-flex h-8 max-w-[160px] shrink-0 items-center">
        <span className="sr-only">State</span>
        {/* Visible pill sized to its label; the native select sits transparently on top for one-tap picking. */}
        <span
          aria-hidden="true"
          className={`pointer-events-none inline-flex h-8 max-w-[160px] items-center gap-1 rounded-full border py-0 pl-3 pr-2 text-[13px] font-semibold ${
            stateActive ? "border-ember bg-ember text-white" : "border-line-2 bg-card text-ink"
          }`}
        >
          <span className="truncate">{stateLabel}</span>
          <ChevronDown className={`size-3.5 shrink-0 ${stateActive ? "text-white" : "text-ink-3"}`} />
        </span>
        <select
          data-testid="mobile-state-select"
          aria-label="Filter by state"
          value={filters.state ?? ""}
          onChange={(e) => p.onState(e.target.value || null)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        >
          <option value="">All USA ({p.regions.totalVenues})</option>
          {statesAlphabetical(p.regions.states).map((s) => (
            <option key={s.code} value={s.code}>
              {s.name} ({s.count})
            </option>
          ))}
        </select>
      </label>

      <CitySelect filters={filters} regions={p.regions} onCity={p.onCity} variant="mobile" testId="mobile-city-select" />

      <div
        className="inline-flex h-8 shrink-0 items-center rounded-full border border-line-2 bg-paper-2 p-0.5"
        role="tablist"
        aria-label="Browse venues, bands, or special events"
      >
        {(
          [
            ["venues", "Venues", p.venueCount],
            ["bands", "Bands", p.bandCount],
            ["events", "Events", p.eventCount ?? 0],
          ] as const
        ).map(([key, label, count]) => {
          const isEvents = key === "events";
          const active = p.view === key;
          const cls = isEvents
            ? active
              ? "bg-[#C4820E] text-white shadow-sm"
              : "bg-mustard-soft/90 text-[#7A4F01]"
            : active
              ? "bg-ink text-white shadow-sm"
              : "text-ink-2";
          return (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={active}
              data-testid={`mobile-view-${key}`}
              onClick={() => p.onView(key)}
              className={`inline-flex h-full items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold transition ${cls}`}
            >
              {key === "bands" && <Music className="size-3" />}
              {isEvents && <Star className={`size-3 ${active ? "fill-white text-white" : "fill-[#C4820E] text-[#C4820E]"}`} />}
              {label}
              <span className={`text-[11px] ${active ? "text-white/85" : isEvents ? "text-[#7A4F01]" : "text-ink-3"}`}>{count}</span>
            </button>
          );
        })}
      </div>

      <button
        type="button"
        data-testid="mobile-near-me"
        aria-pressed={nearMeStatus === "active"}
        onClick={p.onNearMe}
        disabled={nearMeStatus === "locating"}
        className={`inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-3 text-[13px] font-semibold transition ${
          nearMeStatus === "active" ? "border-ocean bg-ocean text-white" : "border-line-2 bg-card text-ink-2"
        }`}
      >
        {nearMeStatus === "locating" ? <Loader2 className="size-3.5 animate-spin" /> : <LocateFixed className="size-3.5" />}
        Near me
      </button>

      {(
        [
          ["tonight", "Tonight"],
          ["weekend", "Weekend"],
        ] as const
      ).map(([mode, label]) => {
        const active = filters.dateMode === mode;
        return (
          <button
            key={mode}
            type="button"
            data-testid={`mobile-date-${mode}`}
            aria-pressed={active}
            onClick={() => p.onChange({ dateMode: active ? "any" : mode })}
            className={pill(active)}
          >
            {label}
          </button>
        );
      })}

      {p.drawerSummary && (
        <button
          type="button"
          onClick={p.onClearDrawerFilters}
          data-testid="mobile-drawer-summary"
          aria-label={`Clear ${p.drawerSummary}`}
          className="inline-flex h-8 shrink-0 items-center gap-1 whitespace-nowrap rounded-full bg-ember-soft px-3 text-[13px] font-semibold text-ember"
        >
          {filters.metro && !filters.styles.length && !filters.music.length && !filters.sizes.length
            ? `${metroShortName(filters.metro)}${!filters.state && filters.metroState ? `, ${filters.metroState}` : ""}`
            : p.drawerSummary}
          <X className="size-3.5 opacity-80" />
        </button>
      )}
    </div>
  );
}
