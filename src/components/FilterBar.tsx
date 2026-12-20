import { Check, ChevronDown, GraduationCap, LocateFixed, Loader2, RotateCcw } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";
import { DANCE_STYLES, MUSIC_TYPES, SIZE_TIERS } from "../../shared/constants";
import type { MusicType, SizeTier } from "../../shared/types";
import { activeFilterCount, type FilterState } from "../lib/filters";
import type { RegionsResponse } from "../../shared/types";
import { metroOptions, metroShortName } from "../lib/regions";
import { MusicDot } from "./Badges";
import { CitySelect } from "./CitySelect";
import { Popover } from "./Popover";

interface FilterBarProps {
  filters: FilterState;
  onChange: (patch: Partial<FilterState>) => void;
  regions: RegionsResponse;
  onState: (state: string | null) => void;
  onMetro: (metro: { name: string; state: string } | null) => void;
  onCity: (city: { name: string; state: string } | null) => void;
  onNearMe: () => void;
  nearMeStatus: "idle" | "locating" | "active";
  onClear: () => void;
}

function chipClass(active: boolean): string {
  return `inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-[13px] font-semibold transition ${
    active
      ? "border-ink bg-ink text-white"
      : "border-line-2 bg-card text-ink-2 hover:border-ink-3 hover:text-ink"
  }`;
}

interface Option<T extends string> {
  value: T;
  label: string;
  hint?: string;
  icon?: ReactNode;
}

function MultiSelectChip<T extends string>({
  label,
  options,
  selected,
  onChange,
  testId,
  note,
}: {
  label: string;
  options: Option<T>[];
  selected: T[];
  onChange: (next: T[]) => void;
  testId: string;
  note?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const toggle = (value: T) =>
    onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  const summary =
    selected.length === 0
      ? label
      : selected.length === 1
        ? options.find((o) => o.value === selected[0])?.label ?? label
        : `${label} · ${selected.length}`;

  return (
    <>
      <button
        ref={ref}
        type="button"
        className={chipClass(selected.length > 0)}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        data-testid={testId}
      >
        {summary}
        <ChevronDown className={`size-3.5 transition ${open ? "rotate-180" : ""}`} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={ref} label={label} className="w-64">
        <div className="p-2" data-testid={`${testId}-options`}>
          <div className="eyebrow px-2 pb-1 pt-1">{label}</div>
          {options.map((option) => {
            const on = selected.includes(option.value);
            return (
              <button
                key={option.value}
                type="button"
                role="checkbox"
                aria-checked={on}
                onClick={() => toggle(option.value)}
                className={`flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left text-sm transition ${
                  on ? "bg-paper-2 font-semibold text-ink" : "text-ink-2 hover:bg-paper"
                }`}
              >
                <span
                  className={`grid size-4.5 shrink-0 place-items-center rounded-md border ${
                    on ? "border-ink bg-ink text-white" : "border-line-2 bg-card"
                  }`}
                >
                  {on && <Check className="size-3" strokeWidth={3} />}
                </span>
                {option.icon}
                <span className="flex-1">{option.label}</span>
                {option.hint && <span className="text-xs font-normal text-ink-3">{option.hint}</span>}
              </button>
            );
          })}
          {note && <p className="px-2 pb-1 pt-2 text-xs text-ink-3">{note}</p>}
          <div className="mt-1 flex justify-between border-t border-line px-1 pt-2">
            <button
              type="button"
              className="rounded-full px-2 py-1 text-xs font-semibold text-ink-3 hover:text-ink disabled:opacity-40"
              disabled={selected.length === 0}
              onClick={() => onChange([])}
            >
              Clear
            </button>
            <button
              type="button"
              className="rounded-full bg-ink px-3 py-1 text-xs font-semibold text-white"
              onClick={() => setOpen(false)}
            >
              Done
            </button>
          </div>
        </div>
      </Popover>
    </>
  );
}

export function FilterBar({ filters, onChange, regions, onState, onMetro, onCity, onNearMe, nearMeStatus, onClear }: FilterBarProps) {
  const count = activeFilterCount(filters);
  const metros = metroOptions(regions, filters.state);
  const total = regions.totalVenues;
  const areaActive = Boolean(filters.bounds);
  return (
    <div className="hidden flex-col gap-2 px-4 py-2.5 lg:flex lg:px-6" data-testid="filter-bar">
      <div className="flex min-w-0 flex-wrap items-center gap-2" data-testid="filter-bar-regions">
      <label className="relative inline-flex shrink-0 items-center">
        <span className="sr-only">State</span>
        <select
          data-testid="state-select"
          aria-label="Filter by state"
          value={filters.state ?? ""}
          onChange={(e) => onState(e.target.value || null)}
          className={`h-[34px] shrink-0 appearance-none rounded-full border py-0 pl-3 pr-8 text-[13px] font-semibold outline-none transition ${
            filters.state && !areaActive
              ? "border-ember bg-ember text-white"
              : "border-line-2 bg-card text-ink hover:border-ink-3"
          }`}
        >
          <option value="">All USA ({total})</option>
          {regions.states.map((s) => (
            <option key={s.code} value={s.code}>
              {s.name} ({s.count})
            </option>
          ))}
        </select>
        <ChevronDown
          className={`pointer-events-none absolute right-2.5 size-3.5 ${filters.state && !areaActive ? "text-white" : "text-ink-3"}`}
        />
      </label>
      <CitySelect filters={filters} regions={regions} onCity={onCity} variant="desktop" testId="city-select" />
      <button
        type="button"
        data-testid="near-me"
        aria-pressed={nearMeStatus === "active"}
        onClick={onNearMe}
        disabled={nearMeStatus === "locating"}
        className={`inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-[13px] font-semibold transition ${
          nearMeStatus === "active"
            ? "border-ocean bg-ocean text-white"
            : "border-line-2 bg-card text-ink-2 hover:border-ink-3 hover:text-ink"
        }`}
      >
        {nearMeStatus === "locating" ? <Loader2 className="size-3.5 animate-spin" /> : <LocateFixed className="size-3.5" />}
        Near me
      </button>
      {metros.length > 0 && (
        <div
          className="scrollbar-none flex w-full min-w-0 items-center gap-1.5 overflow-x-auto pr-6 [mask-image:linear-gradient(to_right,black_calc(100%-2rem),transparent)] sm:w-auto sm:flex-1"
          role="group"
          aria-label="Jump to a metro"
        >
          {!filters.state && <span className="shrink-0 pl-1 text-[11px] font-semibold uppercase tracking-wide text-ink-3">Top metros</span>}
          {metros.map((m) => {
            const active =
              filters.metro === m.name && (filters.metroState ?? filters.state) === m.state && !areaActive;
            return (
              <button
                key={`${m.state}|${m.name}`}
                type="button"
                data-testid={`metro-${m.state}-${m.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`}
                aria-pressed={active}
                onClick={() => onMetro(active ? null : { name: m.name, state: m.state })}
                className={`shrink-0 whitespace-nowrap rounded-full px-3 py-1.5 text-[13px] font-semibold transition ${
                  active ? "bg-ember text-white shadow-sm" : "text-ink-2 hover:bg-paper-2 hover:text-ink"
                }`}
              >
                {metroShortName(m.name)}
                {!filters.state && regions.states.length > 1 ? <span className="opacity-70">, {m.state}</span> : null}
                <span className={`ml-1 text-[11px] ${active ? "text-white/80" : "text-ink-3"}`}>{m.count}</span>
              </button>
            );
          })}
        </div>
      )}
      </div>
      <div className="flex flex-wrap items-center gap-2" data-testid="filter-bar-controls">
      <MultiSelectChip
        label="Dance style"
        testId="filter-style"
        options={DANCE_STYLES.map((s) => ({ value: s, label: s }))}
        selected={filters.styles}
        onChange={(styles) => onChange({ styles })}
      />
      <MultiSelectChip<MusicType>
        label="Music"
        testId="filter-music"
        options={MUSIC_TYPES.map((m) => ({
          value: m.value,
          label: m.label,
          icon: <MusicDot type={m.value} className="size-3" />,
        }))}
        selected={filters.music}
        onChange={(music) => onChange({ music })}
        note="Live Band and DJ also include nights that feature both."
      />
      <MultiSelectChip<SizeTier>
        label="Venue size"
        testId="filter-size"
        options={SIZE_TIERS.map((s) => ({ value: s.value, label: s.label, hint: s.hint }))}
        selected={filters.sizes}
        onChange={(sizes) => onChange({ sizes })}
      />
      <button
        type="button"
        data-testid="filter-college"
        aria-pressed={filters.college}
        onClick={() => onChange({ college: !filters.college })}
        className={chipClass(filters.college)}
        title="Show only college / university swing clubs"
      >
        <GraduationCap className="size-3.5" />
        College clubs
      </button>
      {count > 0 && (
        <button
          type="button"
          onClick={onClear}
          className="inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1.5 text-[13px] font-semibold text-ember hover:bg-ember-soft"
        >
          <RotateCcw className="size-3.5" />
          Clear {count}
        </button>
      )}
      </div>
    </div>
  );
}
