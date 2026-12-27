import { ChevronDown } from "lucide-react";
import type { RegionsResponse } from "../../shared/types";
import type { FilterState } from "../lib/filters";
import { compareAlpha, metroShortName, statesAlphabetical } from "../lib/regions";

export interface CityOption {
  state: string;
  name: string;
  count: number;
}

export const CROSS_STATE = "*";

/**
 * Every metro/city in the selected state, or every metro nationwide grouped by state.
 * Options are listed alphabetically (states by full name, metros by displayed name).
 * A metro that spans several states (e.g. Washington, DC across DC/MD/VA) is listed once, under its largest state.
 */
export function cityGroups(regions: RegionsResponse, state: string | null): { code: string; name: string; cities: CityOption[] }[] {
  if (state) {
    return regions.states
      .filter((s) => s.code === state)
      .map((s) => ({
        code: s.code,
        name: s.name,
        cities: [...s.metros]
          .map((m) => ({ state: s.code, name: m.name, count: m.count }))
          .sort((a, b) => compareAlpha(metroShortName(a.name), metroShortName(b.name))),
      }))
      .filter((g) => g.cities.length > 0);
  }
  const byName = new Map<string, { state: string; count: number; states: number }>();
  for (const s of regions.states) {
    for (const m of s.metros) {
      const prev = byName.get(m.name);
      if (!prev) byName.set(m.name, { state: s.code, count: m.count, states: 1 });
      else byName.set(m.name, { state: m.count > prev.count ? s.code : prev.state, count: prev.count + m.count, states: prev.states + 1 });
    }
  }
  return statesAlphabetical(regions.states)
    .map((s) => ({
      code: s.code,
      name: s.name,
      cities: s.metros
        .filter((m) => byName.get(m.name)?.state === s.code)
        .map((m) => {
          const agg = byName.get(m.name)!;
          return { state: agg.states > 1 ? CROSS_STATE : s.code, name: m.name, count: agg.count };
        })
        .sort((a, b) => compareAlpha(metroShortName(a.name), metroShortName(b.name))),
    }))
    .filter((g) => g.cities.length > 0);
}

export function cityKey(state: string, name: string): string {
  return `${state}|${name}`;
}

interface CitySelectProps {
  filters: FilterState;
  regions: RegionsResponse;
  /** Called with the chosen city (and its state), or null for "All cities". */
  onCity: (city: { name: string; state: string } | null) => void;
  variant: "mobile" | "desktop";
  testId: string;
}

/** Compact one-tap City / Metro dropdown used next to the State picker on mobile and desktop. */
export function CitySelect({ filters, regions, onCity, variant, testId }: CitySelectProps) {
  const areaActive = Boolean(filters.bounds);
  const metroState = filters.metroState ?? filters.state;
  // A metro picked from the All-USA chips keeps filters.state null but records metroState.
  const listState = filters.state ?? (filters.metro ? metroState : null);
  const effectiveGroups = cityGroups(regions, listState);
  const crossState =
    Boolean(filters.metro) &&
    !filters.state &&
    !filters.metroState &&
    regions.states.filter((s) => s.metros.some((m) => m.name === filters.metro)).length > 1;
  const selected = filters.metro && !areaActive ? cityKey(crossState ? CROSS_STATE : (metroState ?? ""), filters.metro) : "";
  const active = Boolean(selected);
  const mobile = variant === "mobile";
  const selectedName = active ? metroShortName(filters.metro ?? "") : "All cities";
  return (
    <label className={`relative inline-flex shrink-0 items-center ${mobile ? "h-8 max-w-[168px]" : ""}`}>
      <span className="sr-only">City / Metro</span>
      {mobile && (
        <span
          aria-hidden="true"
          className={`pointer-events-none inline-flex h-8 max-w-[168px] items-center gap-1 rounded-full border py-0 pl-3 pr-2 text-[13px] font-semibold ${
            active ? "border-ember bg-ember text-white" : "border-line-2 bg-card text-ink"
          }`}
        >
          <span className="truncate">{selectedName}</span>
          <ChevronDown className={`size-3.5 shrink-0 ${active ? "text-white" : "text-ink-3"}`} />
        </span>
      )}
      <select
        data-testid={testId}
        aria-label="Filter by city or metro"
        value={selected}
        onChange={(e) => {
          const v = e.target.value;
          if (!v) return onCity(null);
          const idx = v.indexOf("|");
          onCity({ state: v.slice(0, idx), name: v.slice(idx + 1) });
        }}
        className={`${
            mobile
              ? "absolute inset-0 h-full w-full cursor-pointer opacity-0"
              : "h-[34px] max-w-[210px] shrink-0 appearance-none truncate rounded-full border py-0 pl-3 pr-8 text-[13px] font-semibold outline-none transition"
          } ${
          active ? "border-ember bg-ember text-white" : "border-line-2 bg-card text-ink hover:border-ink-3"
        }`}
      >
        <option value="">All cities</option>
        {listState
          ? effectiveGroups.flatMap((g) =>
              g.cities.map((c) => (
                <option key={cityKey(c.state, c.name)} value={cityKey(c.state, c.name)}>
                  {metroShortName(c.name)} ({c.count})
                </option>
              )),
            )
          : effectiveGroups.map((g) => (
              <optgroup key={g.code} label={g.name}>
                {g.cities.map((c) => (
                  <option key={cityKey(c.state, c.name)} value={cityKey(c.state, c.name)}>
                    {metroShortName(c.name)}
                    {c.state !== CROSS_STATE ? `, ${c.state}` : ""} ({c.count})
                  </option>
                ))}
              </optgroup>
            ))}
      </select>
      {!mobile && <ChevronDown
        className={`pointer-events-none absolute ${mobile ? "right-2" : "right-2.5"} size-3.5 ${active ? "text-white" : "text-ink-3"}`}
      />}
    </label>
  );
}
