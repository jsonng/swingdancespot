import { ChevronDown, Loader2, LocateFixed, Music, X } from "lucide-react";
import type { RegionsResponse } from "../../shared/types";
import type { FilterState } from "../lib/filters";
import { metroShortName } from "../lib/regions";

interface MobileQuickStripProps {
  filters: FilterState;
  onChange: (patch: Partial<FilterState>) => void;
  regions: RegionsResponse;
  onState: (state: string | null) => void;
  onMetro: (metro: { name: string; state: string } | null) => void;
  onNearMe: () => void;
  nearMeStatus: "idle" | "locating" | "active";
  view: "venues" | "bands";
  venueCount: number;
  bandCount: number;
  onView: (view: "venues" | "bands") => void;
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
  return (
    <div
      className="scrollbar-none flex items-center gap-1.5 overflow-x-auto px-4 py-2 lg:hidden"
      data-testid="mobile-quick-strip"
    >
      <div
        className="inline-flex h-8 shrink-0 items-center rounded-full border border-line-2 bg-paper-2 p-0.5"
        role="tablist"
        aria-label="Browse venues or bands"
      >
        {(
          [
            ["venues", "Venues", p.venueCount],
            ["bands", "Bands", p.bandCount],
          ] as const
        ).map(([key, label, count]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={p.view === key}
            data-testid={`mobile-view-${key}`}
            onClick={() => p.onView(key)}
            className={`inline-flex h-full items-center gap-1 rounded-full px-2.5 text-[12.5px] font-semibold transition ${
              p.view === key ? "bg-ink text-white shadow-sm" : "text-ink-2"
            }`}
          >
            {key === "bands" && <Music className="size-3" />}
            {label}
            <span className={`text-[11px] ${p.view === key ? "text-white/75" : "text-ink-3"}`}>{count}</span>
          </button>
        ))}
      </div>

      <label className="relative inline-flex shrink-0 items-center">
        <span className="sr-only">State</span>
        <select
          data-testid="mobile-state-select"
          aria-label="Filter by state"
          value={filters.state ?? ""}
          onChange={(e) => p.onState(e.target.value || null)}
          className={`h-8 shrink-0 appearance-none rounded-full border py-0 pl-3 pr-7 text-[13px] font-semibold outline-none ${
            stateActive ? "border-ember bg-ember text-white" : "border-line-2 bg-card text-ink"
          }`}
        >
          <option value="">All USA ({p.regions.totalVenues})</option>
          {p.regions.states.map((s) => (
            <option key={s.code} value={s.code}>
              {s.name} ({s.count})
            </option>
          ))}
        </select>
        <ChevronDown className={`pointer-events-none absolute right-2 size-3.5 ${stateActive ? "text-white" : "text-ink-3"}`} />
      </label>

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
