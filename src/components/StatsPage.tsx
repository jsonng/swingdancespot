import { ArrowLeft, BarChart3, Check, ChevronDown, GraduationCap, Music, Plus, RotateCcw, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { DANCE_STYLES, MUSIC_TYPES, WEEKDAY_LONG, WEEKDAY_SHORT } from "../../shared/constants";
import {
  browseUrl,
  computeStats,
  EMPTY_STATS_FILTERS,
  filterStatsBands,
  filterStatsVenues,
  PILLAR_MAX,
  statsFilterCount,
  type SceneStats,
  type StatsFilters,
  type StatsResponse,
} from "../../shared/stats";
import type { Band, MusicType, RegionsResponse, SubmitDanceInput, Venue } from "../../shared/types";
import { api } from "../lib/api";
import { DEFAULT_FILTERS, type FilterState } from "../lib/filters";
import { regionsFromVenues, statesAlphabetical } from "../lib/regions";
import { initialStatsFilters, saveStatsFilters } from "../lib/filter-storage";
import { MusicDot } from "./Badges";
import { CitySelect } from "./CitySelect";
import { Popover } from "./Popover";
import { BrandLogo } from "./BrandLogo";
import { X_PROFILE_URL, XLogo } from "./XLink";
import { SubmitDanceModal } from "./SubmitDanceModal";
import { useToast } from "./Toasts";

type Tab = "metros" | "states";
type MetroSort = "overall" | "live" | "nights" | "small";

const METRO_SORTS: { key: MetroSort; label: string }[] = [
  { key: "overall", label: "Overall Score" },
  { key: "live", label: "Best Live Music" },
  { key: "nights", label: "Most Weekly Dances" },
  { key: "small", label: "Small-Scene Standouts (3–8)" },
];

const PILLARS: { key: keyof typeof PILLAR_MAX; label: string; detail: (s: SceneStats) => string }[] = [
  { key: "rhythm", label: "Weekly Rhythm & Volume", detail: (s) => s.weeklyVenueCount + " of " + s.venueCount + " venues dance weekly" },
  {
    key: "liveMusic",
    label: "Live Music & Bands",
    detail: (s) => Math.round(s.liveShare * 100) + "% live-music share · " + s.bandCount + " bands",
  },
  { key: "days", label: "Days-of-Week Coverage", detail: (s) => s.daysCovered + " of 7 nights" },
  { key: "styles", label: "Style Diversity", detail: (s) => s.coreStyles.length + " of 6 core styles" },
  { key: "scale", label: "Scale & Venue Footprint", detail: (s) => s.venueCount + " venues · size weight " + s.weightedVenues },
  { key: "beginner", label: "Beginner-Friendliness", detail: (s) => Math.round(s.beginnerShare * 100) + "% offer a beginner lesson" },
];

function pct(n: number): string {
  return Math.round(n * 100) + "%";
}

function sceneSubLabel(s: SceneStats): string {
  return s.kind === "metro" ? s.stateLabel : s.stateLabel;
}

function CoverageBadge({ coverage }: { coverage?: SceneStats["coverage"] }) {
  if (!coverage) return null;
  return coverage === "statewide" ? (
    <span className="rounded-full bg-sage-soft px-1.5 py-0.5 text-[10px] font-semibold text-sage" data-testid="coverage-statewide">
      Statewide
    </span>
  ) : (
    <span className="rounded-full bg-paper-2 px-1.5 py-0.5 text-[10px] font-semibold text-ink-3" data-testid="coverage-major">
      Major Metro Only
    </span>
  );
}

function BarList({ items, testId }: { items: { label: string; value: number; highlight?: boolean }[]; testId: string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <ul className="space-y-1.5" data-testid={testId}>
      {items.map((i) => (
        <li key={i.label} className="grid grid-cols-[4.5rem_1fr_2rem] items-center gap-2 text-xs">
          <span className={"truncate " + (i.highlight ? "font-semibold text-ember" : "text-ink-2")}>{i.label}</span>
          <span className="h-2 overflow-hidden rounded-full bg-paper-2">
            <span
              className={"block h-full rounded-full " + (i.highlight ? "bg-ember" : "bg-ink/60")}
              style={{ width: (i.value / max) * 100 + "%" }}
            />
          </span>
          <span className="text-right tabular-nums text-ink-2">{i.value}</span>
        </li>
      ))}
    </ul>
  );
}

function PillarBreakdown({ scene }: { scene: SceneStats }) {
  return (
    <div className="space-y-2" data-testid="pillar-breakdown">
      {PILLARS.map((p) => {
        const value = scene.pillars[p.key];
        const max = PILLAR_MAX[p.key];
        return (
          <div key={p.key} data-testid={"pillar-" + p.key}>
            <div className="flex items-baseline justify-between gap-2 text-xs">
              <span className="font-medium text-ink">{p.label}</span>
              <span className="shrink-0 tabular-nums text-ink-2">
                <span className="font-semibold text-ink">{value.toFixed(1)}</span> / {max}
              </span>
            </div>
            <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-paper-2">
              <div className="h-full rounded-full bg-ember" style={{ width: Math.min(100, (value / max) * 100) + "%" }} />
            </div>
            <p className="mt-0.5 text-[11px] text-ink-3">{p.detail(scene)}</p>
          </div>
        );
      })}
    </div>
  );
}

function SceneNightBars({ scene }: { scene: SceneStats }) {
  const busiest = Math.max(0, ...scene.nightsOfWeek.map((n) => n.count));
  const items = scene.nightsOfWeek.map((n) => ({
    label: n.label.slice(0, 3),
    value: n.count,
    highlight: busiest > 0 && n.count === busiest,
  }));
  return <BarList testId="scene-nights-bars" items={items} />;
}

function ScenePanel({ scene }: { scene: SceneStats }) {
  const music = scene.musicSplit;
  return (
    <div className="mt-3 grid gap-2 sm:grid-cols-2 sm:gap-3" data-testid="scene-panel-stats">
      <div className="rounded-lg border border-line bg-card p-3" data-testid="scene-busiest-nights">
        <h4 className="mb-2 text-[11px] font-semibold uppercase tracking-wide text-ink-3">Busiest Nights</h4>
        <SceneNightBars scene={scene} />
      </div>
      <div className="rounded-lg border border-line bg-card p-3" data-testid="scene-music-styles">
        <h4 className="mb-2 flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-3">
          <Music className="size-3.5" /> Music Split
        </h4>
        <BarList
          testId="scene-music-bars"
          items={[
            { label: "Live band", value: music.live_band },
            { label: "Both", value: music.both },
            { label: "DJ", value: music.dj },
            ...(music.unknown ? [{ label: "Not listed", value: music.unknown }] : []),
          ]}
        />
        {scene.topStyles.length > 0 && (
          <>
            <h4 className="mb-1.5 mt-3 text-[11px] font-semibold uppercase tracking-wide text-ink-3">Top Styles</h4>
            <div className="flex flex-wrap gap-1.5" data-testid="scene-top-styles">
              {scene.topStyles.map((st) => (
                <span key={st.style} className="rounded-full bg-paper-2 px-2 py-0.5 text-[11px] text-ink-2">
                  {st.style} <span className="font-semibold text-ink">{st.venues}</span>
                </span>
              ))}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

function LeaderboardRow({
  scene,
  rank,
  displayScore,
  scoreLabel,
  expanded,
  onToggle,
}: {
  scene: SceneStats;
  rank: number;
  displayScore: number;
  scoreLabel: string;
  expanded: boolean;
  onToggle: () => void;
}) {
  const panelId = "scene-panel-" + scene.kind + "-" + scene.key.replace(/\W+/g, "-");
  return (
    <li className="border-b border-line last:border-b-0" data-testid="scene-row">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={expanded}
        aria-controls={panelId}
        className="flex w-full items-center gap-2.5 px-3 py-2.5 text-left transition hover:bg-paper-2/60 sm:gap-3 sm:px-4"
      >
        <span
          className={
            "grid size-7 shrink-0 place-items-center rounded-full text-xs font-bold tabular-nums " +
            (rank <= 3 ? "bg-ember text-white" : "bg-paper-2 text-ink-2")
          }
        >
          {rank}
        </span>
        <span className="min-w-0 flex-1">
          <span className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
            <span className="truncate font-display text-[15px] font-semibold text-ink sm:text-base">{scene.name}</span>
            {scene.kind === "metro" && <span className="text-xs text-ink-3">{sceneSubLabel(scene)}</span>}
            {scene.kind === "state" && <CoverageBadge coverage={scene.coverage} />}
          </span>
          <span className="mt-0.5 flex flex-wrap gap-x-2 text-[11px] text-ink-3 sm:text-xs">
            <span>{scene.venueCount} venues</span>
            <span>{scene.weeklyVenueCount} weekly</span>
            <span>{scene.bandCount} bands</span>
            <span>{pct(scene.liveShare)} live</span>
          </span>
        </span>
        <span className="shrink-0 text-right">
          <span className="inline-flex items-baseline gap-0.5 rounded-full bg-ember-soft px-2 py-0.5 text-sm font-bold tabular-nums text-ember-dark">
            {displayScore.toFixed(1)}
            <span className="text-[10px] font-medium opacity-70">/100</span>
          </span>
          <span className="mt-0.5 block text-[10px] text-ink-3">{scoreLabel}</span>
        </span>
        <ChevronDown className={"size-4 shrink-0 text-ink-3 transition " + (expanded ? "rotate-180" : "")} />
      </button>
      {expanded && (
        <div id={panelId} className="border-t border-line/70 bg-paper/60 px-3 pb-3 pt-3 sm:px-4">
          <div className="mb-2 flex items-baseline justify-between">
            <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-3">Vitality Score breakdown</h3>
            <span className="text-xs tabular-nums text-ink-2">
              <span className="font-semibold text-ink">{scene.score.toFixed(1)}</span> / 100
            </span>
          </div>
          <PillarBreakdown scene={scene} />
          <ScenePanel scene={scene} />
          {scene.venueCount >= 3 && scene.venueCount <= 8 && scene.kind === "metro" && (
            <p className="mt-2 text-[11px] text-ink-3">
              Small-scene quality: <span className="font-semibold text-ink-2">{scene.smallSceneScore.toFixed(1)}</span> / 100
            </p>
          )}
          <a
            href={browseUrl(scene)}
            data-testid="browse-scene"
            className="mt-3 inline-flex h-9 items-center rounded-full bg-ink px-4 text-sm font-semibold text-white transition hover:bg-ink-2"
          >
            Browse {scene.venueCount} {scene.kind === "metro" ? scene.name : scene.name} venues →
          </a>
        </div>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* Filter bar (matches the main list view's filters and visual style)   */
/* ------------------------------------------------------------------ */

function chipClass(active: boolean): string {
  return (
    "inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3 py-1.5 text-[13px] font-semibold transition " +
    (active ? "border-ink bg-ink text-white" : "border-line-2 bg-card text-ink-2 hover:border-ink-3 hover:text-ink")
  );
}

function sheetPill(active: boolean): string {
  return (
    "inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-2 text-sm font-semibold transition " +
    (active ? "border-ink bg-ink text-white" : "border-line-2 bg-card text-ink-2 hover:border-ink-3 hover:text-ink")
  );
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
  options: { value: T; label: string; icon?: ReactNode }[];
  selected: T[];
  onChange: (next: T[]) => void;
  testId: string;
  note?: string;
}) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const toggle = (value: T) => onChange(selected.includes(value) ? selected.filter((v) => v !== value) : [...selected, value]);
  const summary =
    selected.length === 0
      ? label
      : selected.length === 1
        ? (options.find((o) => o.value === selected[0])?.label ?? label)
        : label + " · " + selected.length;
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
        <ChevronDown className={"size-3.5 transition " + (open ? "rotate-180" : "")} />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={ref} label={label} className="w-64">
        <div className="p-2" data-testid={testId + "-options"}>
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
                className={
                  "flex w-full items-center gap-2.5 rounded-xl px-2 py-2 text-left text-sm transition " +
                  (on ? "bg-paper-2 font-semibold text-ink" : "text-ink-2 hover:bg-paper")
                }
              >
                <span
                  className={
                    "grid size-4.5 shrink-0 place-items-center rounded-md border " +
                    (on ? "border-ink bg-ink text-white" : "border-line-2 bg-card")
                  }
                >
                  {on && <Check className="size-3" strokeWidth={3} />}
                </span>
                {option.icon}
                <span className="flex-1">{option.label}</span>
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
            <button type="button" className="rounded-full bg-ink px-3 py-1 text-xs font-semibold text-white" onClick={() => setOpen(false)}>
              Done
            </button>
          </div>
        </div>
      </Popover>
    </>
  );
}

const STYLE_OPTIONS = DANCE_STYLES.map((s) => ({ value: s as string, label: s as string }));
const MUSIC_OPTIONS = MUSIC_TYPES.map((m) => ({
  value: m.value,
  label: m.label,
  icon: <MusicDot type={m.value} className="size-3" />,
}));
const MUSIC_NOTE = "Live Band and DJ also include nights that feature both.";

function DaySelect({ value, onChange, testId, mobile }: { value: number | null; onChange: (d: number | null) => void; testId: string; mobile?: boolean }) {
  const active = value !== null;
  return (
    <label className="relative inline-flex shrink-0 items-center">
      <span className="sr-only">Day of week</span>
      <select
        data-testid={testId}
        aria-label="Filter by day of week"
        value={value === null ? "" : String(value)}
        onChange={(e) => onChange(e.target.value === "" ? null : Number(e.target.value))}
        className={
          (mobile ? "h-10 " : "h-[34px] ") +
          "shrink-0 appearance-none rounded-full border py-0 pl-3 pr-8 text-[13px] font-semibold outline-none transition " +
          (active ? "border-ink bg-ink text-white" : "border-line-2 bg-card text-ink hover:border-ink-3")
        }
      >
        <option value="">Any day</option>
        {WEEKDAY_LONG.map((d, i) => (
          <option key={d} value={i}>
            {d}
          </option>
        ))}
      </select>
      <ChevronDown className={"pointer-events-none absolute right-2.5 size-3.5 " + (active ? "text-white" : "text-ink-3")} />
    </label>
  );
}

interface StatsFilterProps {
  filters: StatsFilters;
  regions: RegionsResponse;
  onChange: (patch: Partial<StatsFilters>) => void;
  onState: (state: string | null) => void;
  onCity: (city: { name: string; state: string } | null) => void;
  onClear: () => void;
}

function StatsDesktopFilters({ filters, regions, onChange, onState, onCity, onClear }: StatsFilterProps) {
  const count = statsFilterCount(filters);
  const cityFilters: FilterState = { ...DEFAULT_FILTERS, state: filters.state, metro: filters.metro, metroState: filters.metroState };
  return (
    <div className="mt-5 hidden flex-col gap-2 lg:flex" data-testid="stats-filter-bar">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <label className="relative inline-flex shrink-0 items-center">
          <span className="sr-only">State</span>
          <select
            data-testid="stats-state-select"
            aria-label="Filter by state"
            value={filters.state ?? ""}
            onChange={(e) => onState(e.target.value || null)}
            className={
              "h-[34px] shrink-0 appearance-none rounded-full border py-0 pl-3 pr-8 text-[13px] font-semibold outline-none transition " +
              (filters.state ? "border-ember bg-ember text-white" : "border-line-2 bg-card text-ink hover:border-ink-3")
            }
          >
            <option value="">All USA ({regions.totalVenues})</option>
            {statesAlphabetical(regions.states).map((s) => (
              <option key={s.code} value={s.code}>
                {s.name} ({s.count})
              </option>
            ))}
          </select>
          <ChevronDown className={"pointer-events-none absolute right-2.5 size-3.5 " + (filters.state ? "text-white" : "text-ink-3")} />
        </label>
        <CitySelect filters={cityFilters} regions={regions} onCity={onCity} variant="desktop" testId="stats-city-select" />
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <MultiSelectChip label="Dance style" testId="stats-filter-style" options={STYLE_OPTIONS} selected={filters.styles} onChange={(styles) => onChange({ styles })} />
        <MultiSelectChip<MusicType>
          label="Music"
          testId="stats-filter-music"
          options={MUSIC_OPTIONS}
          selected={filters.music}
          onChange={(music) => onChange({ music })}
          note={MUSIC_NOTE}
        />
        <DaySelect value={filters.day} onChange={(day) => onChange({ day })} testId="stats-filter-day" />
        <button
          type="button"
          data-testid="stats-filter-college"
          aria-pressed={filters.college}
          onClick={() => onChange({ college: !filters.college })}
          className={chipClass(filters.college)}
          title="Show college & university clubs, on-campus dances, and college bands"
        >
          <GraduationCap className="size-3.5" />
          College Scene
        </button>
        {count > 0 && (
          <button
            type="button"
            onClick={onClear}
            data-testid="stats-clear-filters"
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

function StatsMobileStrip({ filters, regions, onState, onCity }: Omit<StatsFilterProps, "onChange" | "onClear">) {
  const cityFilters: FilterState = { ...DEFAULT_FILTERS, state: filters.state, metro: filters.metro, metroState: filters.metroState };
  const stateActive = Boolean(filters.state);
  const stateLabel = filters.state ? (regions.states.find((s) => s.code === filters.state)?.name ?? filters.state) : "All USA (" + regions.totalVenues + ")";
  return (
    <div className="scrollbar-none -mx-3 mt-4 flex items-center gap-1.5 overflow-x-auto px-3 lg:hidden" data-testid="stats-mobile-strip">
      <label className="relative inline-flex h-8 max-w-[160px] shrink-0 items-center">
        <span className="sr-only">State</span>
        <span
          aria-hidden="true"
          className={
            "pointer-events-none inline-flex h-8 max-w-[160px] items-center gap-1 rounded-full border py-0 pl-3 pr-2 text-[13px] font-semibold " +
            (stateActive ? "border-ember bg-ember text-white" : "border-line-2 bg-card text-ink")
          }
        >
          <span className="truncate">{stateLabel}</span>
          <ChevronDown className={"size-3.5 shrink-0 " + (stateActive ? "text-white" : "text-ink-3")} />
        </span>
        <select
          data-testid="stats-mobile-state-select"
          aria-label="Filter by state"
          value={filters.state ?? ""}
          onChange={(e) => onState(e.target.value || null)}
          className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
        >
          <option value="">All USA ({regions.totalVenues})</option>
          {statesAlphabetical(regions.states).map((s) => (
            <option key={s.code} value={s.code}>
              {s.name} ({s.count})
            </option>
          ))}
        </select>
      </label>
      <CitySelect filters={cityFilters} regions={regions} onCity={onCity} variant="mobile" testId="stats-mobile-city-select" />
      {filters.day !== null && (
        <span className="inline-flex h-8 shrink-0 items-center rounded-full bg-ember-soft px-3 text-[13px] font-semibold text-ember">
          {WEEKDAY_LONG[filters.day]}
        </span>
      )}
    </div>
  );
}

function SheetSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-b border-line px-5 py-4 last:border-b-0">
      <h3 className="mb-2.5 text-[13px] font-bold uppercase tracking-wide text-ink-3">{title}</h3>
      {children}
    </section>
  );
}

function StatsFilterSheet({
  open,
  onClose,
  resultLabel,
  ...p
}: StatsFilterProps & { open: boolean; onClose: () => void; resultLabel: string }) {
  const { filters, regions, onChange, onState, onClear } = p;
  const closeRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    closeRef.current?.focus({ preventScroll: true });
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);
  if (!open || typeof document === "undefined") return null;
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");
  return createPortal(
    <div className="fixed inset-0 z-[1400] lg:hidden" data-testid="stats-filter-sheet">
      <button type="button" aria-label="Close filters" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-ink/45 backdrop-blur-[1px]" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Filters"
        className="animate-sheet-up absolute inset-x-0 bottom-0 flex max-h-[85vh] flex-col rounded-t-2xl bg-paper shadow-[0_-12px_40px_rgb(30_26_22/0.25)]"
      >
        <div className="relative flex shrink-0 items-center justify-between border-b border-line px-5 pb-3 pt-4">
          <span className="absolute left-1/2 top-1.5 h-1 w-10 -translate-x-1/2 rounded-full bg-line-2" aria-hidden />
          <h2 className="font-display text-xl font-semibold tracking-tight">Filters</h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            data-testid="stats-close-filters"
            aria-label="Close filters"
            className="grid size-9 place-items-center rounded-full bg-paper-2 text-ink-2 hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </div>
        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <SheetSection title="Location">
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative inline-flex shrink-0 items-center">
                <span className="sr-only">State</span>
                <select
                  data-testid="stats-sheet-state-select"
                  aria-label="Filter by state"
                  value={filters.state ?? ""}
                  onChange={(e) => onState(e.target.value || null)}
                  className={
                    "h-10 shrink-0 appearance-none rounded-full border py-0 pl-3.5 pr-9 text-sm font-semibold outline-none " +
                    (filters.state ? "border-ember bg-ember text-white" : "border-line-2 bg-card text-ink")
                  }
                >
                  <option value="">All USA ({regions.totalVenues})</option>
                  {statesAlphabetical(regions.states).map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.name} ({s.count})
                    </option>
                  ))}
                </select>
                <ChevronDown className={"pointer-events-none absolute right-3 size-4 " + (filters.state ? "text-white" : "text-ink-3")} />
              </label>
              <CitySelect
                filters={{ ...DEFAULT_FILTERS, state: filters.state, metro: filters.metro, metroState: filters.metroState }}
                regions={regions}
                onCity={p.onCity}
                variant="desktop"
                testId="stats-sheet-city-select"
              />
            </div>
          </SheetSection>
          <SheetSection title="Day of week">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Day of week">
              <button type="button" aria-pressed={filters.day === null} data-testid="stats-sheet-day-any" onClick={() => onChange({ day: null })} className={sheetPill(filters.day === null)}>
                Any day
              </button>
              {WEEKDAY_SHORT.map((d, i) => (
                <button
                  key={d}
                  type="button"
                  aria-pressed={filters.day === i}
                  data-testid={"stats-sheet-day-" + i}
                  onClick={() => onChange({ day: filters.day === i ? null : i })}
                  className={sheetPill(filters.day === i)}
                >
                  {d}
                </button>
              ))}
            </div>
          </SheetSection>
          <SheetSection title="Dance style">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Dance style">
              {DANCE_STYLES.map((s) => {
                const on = filters.styles.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    data-testid={"stats-sheet-style-" + slug(s)}
                    onClick={() => onChange({ styles: toggle(filters.styles, s) })}
                    className={sheetPill(on)}
                  >
                    {on && <Check className="size-3.5" strokeWidth={3} />}
                    {s}
                  </button>
                );
              })}
            </div>
          </SheetSection>
          <SheetSection title="Music">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Music">
              {MUSIC_TYPES.map((m) => {
                const on = filters.music.includes(m.value);
                return (
                  <button
                    key={m.value}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    data-testid={"stats-sheet-music-" + m.value}
                    onClick={() => onChange({ music: toggle(filters.music, m.value) })}
                    className={sheetPill(on)}
                  >
                    <MusicDot type={m.value} className="size-3" />
                    {m.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-ink-3">{MUSIC_NOTE}</p>
          </SheetSection>
          <SheetSection title="College Scene">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={filters.college}
                data-testid="stats-sheet-college"
                onClick={() => onChange({ college: !filters.college })}
                className={sheetPill(filters.college)}
              >
                {filters.college ? <Check className="size-3.5" strokeWidth={3} /> : <GraduationCap className="size-4" />}
                College Scene
              </button>
            </div>
          </SheetSection>
        </div>
        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line bg-paper px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
          <button
            type="button"
            onClick={onClear}
            data-testid="stats-sheet-clear-all"
            className="rounded-full px-2 py-2 text-sm font-semibold text-ink underline underline-offset-4 hover:text-ember"
          >
            Clear all
          </button>
          <button
            type="button"
            onClick={onClose}
            data-testid="stats-sheet-show-results"
            className="inline-flex h-11 items-center gap-1.5 rounded-full bg-ember px-5 text-sm font-semibold text-white shadow-sm hover:bg-ember-dark"
          >
            {resultLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function StatsPage() {
  const toast = useToast();
  const [data, setData] = useState<{ venues: Venue[]; bands: Band[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Saved /stats filters (localStorage) restore on reload; URL filter params win.
  const [filters, setFilters] = useState<StatsFilters>(() => {
    try {
      return initialStatsFilters(window.location.search);
    } catch {
      return EMPTY_STATS_FILTERS;
    }
  });
  useEffect(() => {
    saveStatsFilters(filters);
  }, [filters]);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [tab, setTab] = useState<Tab>("metros");
  const [sort, setSort] = useState<MetroSort>("overall");
  const [expanded, setExpanded] = useState<string | null>(null);
  const [submitOpen, setSubmitOpen] = useState(false);

  useEffect(() => {
    document.title = "US Swing Scene Rankings · SwingDanceSpot";
    let cancelled = false;
    Promise.all([
      fetch("/api/venues").then((r) => {
        if (!r.ok) throw new Error("Venues unavailable");
        return r.json() as Promise<{ venues: Venue[] }>;
      }),
      fetch("/api/bands").then((r) => {
        if (!r.ok) throw new Error("Bands unavailable");
        return r.json() as Promise<{ bands: Band[] }>;
      }),
    ])
      .then(([v, b]) => !cancelled && setData({ venues: v.venues, bands: b.bands }))
      .catch(() => !cancelled && setError("Couldn't load the rankings right now. Please try again."));
    if (window.location.hash === "#methodology") {
      setTimeout(() => document.getElementById("methodology")?.scrollIntoView(), 400);
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const regions = useMemo<RegionsResponse>(() => regionsFromVenues(data?.venues ?? []), [data]);

  const filteredVenues = useMemo(() => (data ? filterStatsVenues(data.venues, filters) : []), [data, filters]);
  const stats = useMemo<StatsResponse | null>(() => {
    if (!data) return null;
    const bands = filterStatsBands(data.bands, filters, filteredVenues);
    return computeStats(filteredVenues, bands);
  }, [data, filters, filteredVenues]);

  const patchFilters = (patch: Partial<StatsFilters>) => setFilters((f) => ({ ...f, ...patch }));
  const pickState = (state: string | null) => setFilters((f) => ({ ...f, state, metro: null, metroState: null }));
  const pickCity = (city: { name: string; state: string } | null) =>
    setFilters((f) => {
      if (!city) return { ...f, metro: null, metroState: null };
      const crossState = city.state === "*";
      return {
        ...f,
        state: crossState ? (f.state && data?.venues.some((v) => v.metro === city.name && (v.state || "TX").toUpperCase() === f.state) ? f.state : null) : (f.state ?? city.state),
        metro: city.name,
        metroState: null,
      };
    });
  const clearFilters = () => setFilters(EMPTY_STATS_FILTERS);
  const filterCount = statsFilterCount(filters);

  const rows = useMemo(() => {
    if (!stats) return [];
    if (tab === "states") return stats.states.map((s) => ({ scene: s, score: s.score, label: "Vitality" }));
    let list = stats.metros;
    if (sort === "small") list = list.filter((m) => m.venueCount >= 3 && m.venueCount <= 8);
    const sorted = [...list];
    if (sort === "live") sorted.sort((a, b) => b.pillars.liveMusic - a.pillars.liveMusic || b.score - a.score);
    else if (sort === "nights") sorted.sort((a, b) => b.weeklyVenueCount - a.weeklyVenueCount || b.score - a.score);
    else if (sort === "small") sorted.sort((a, b) => b.smallSceneScore - a.smallSceneScore || b.score - a.score);
    else sorted.sort((a, b) => a.rank - b.rank);
    return sorted.map((s) => ({
      scene: s,
      score: sort === "small" ? s.smallSceneScore : sort === "live" ? s.pillars.liveMusic * 5 : s.score,
      label: sort === "small" ? "Quality" : sort === "live" ? "Live music" : "Vitality",
    }));
  }, [stats, tab, sort]);

  const submitDance = async (input: SubmitDanceInput) => {
    const res = await api.submit(input);
    toast.show("Submitted for review! Once approved, it will appear on SwingDanceSpot.");
    return res.venue;
  };

  // Auto-expand when a State or Metro selection leaves exactly one leaderboard row.
  const locationSelected = Boolean(filters.state || filters.metro);
  const rowIds = rows.map((r) => r.scene.kind + ":" + r.scene.key);
  const rowIdsKey = rowIds.join("|");
  useEffect(() => {
    if (locationSelected && rows.length === 1) setExpanded(rowIds[0]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [locationSelected, rowIdsKey, tab, sort]);

  return (
    <div className="min-h-dvh overflow-x-hidden bg-paper text-ink" data-testid="stats-page">
      <header className="sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur">
        <div className="mx-auto flex max-w-5xl items-center gap-2 px-3 py-2 sm:px-6">
          <a
            href="/"
            data-testid="back-to-map"
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full border border-line-2 bg-card px-2.5 text-sm font-semibold text-ink-2 transition hover:border-ink hover:text-ink"
          >
            <ArrowLeft className="size-4" />
            <span className="sm:hidden">Back</span>
            <span className="hidden sm:inline">Back to Map</span>
          </a>
          <a href="/" className="flex min-w-0 items-center gap-1.5" aria-label="SwingDanceSpot home">
            <BrandLogo className="h-7 w-auto" />
            <span className="hidden truncate font-display text-[19px] font-semibold italic tracking-tight min-[420px]:inline">
              SwingDance<span className="not-italic text-ember">Spot</span>
            </span>
          </a>
          <button
            type="button"
            onClick={() => setSheetOpen(true)}
            data-testid="stats-open-filters"
            aria-haspopup="dialog"
            aria-label={filterCount > 0 ? "Filters, " + filterCount + " active" : "Filters"}
            className={
              "ml-auto inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition lg:hidden " +
              (filterCount > 0 ? "border-ink bg-ink text-white" : "border-line-2 bg-card text-ink hover:border-ink")
            }
          >
            <SlidersHorizontal className="size-4" />
            Filters
            {filterCount > 0 && (
              <span
                data-testid="stats-filters-badge"
                className="grid h-5 min-w-5 place-items-center rounded-full bg-ember px-1.5 text-[11px] font-bold leading-none text-white"
              >
                {filterCount}
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubmitOpen(true)}
            data-testid="stats-submit"
            className="inline-flex h-9 shrink-0 items-center gap-1 rounded-full bg-ember px-3 text-sm font-semibold text-white shadow-sm transition hover:bg-ember-dark lg:ml-auto"
          >
            <Plus className="size-4" strokeWidth={2.5} />
            <span className="hidden sm:inline">Submit a Dance</span>
            <span className="sm:hidden">Add</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-3 pb-10 pt-5 sm:px-6 sm:pt-8">
        <div className="flex items-start gap-3">
          <span className="mt-1 hidden size-10 place-items-center rounded-xl bg-ember-soft text-ember sm:grid">
            <BarChart3 className="size-5" />
          </span>
          <div className="min-w-0">
            <h1 className="font-display text-[26px] font-semibold leading-tight tracking-tight sm:text-4xl">US Swing Scene Rankings</h1>
            <p className="mt-1 text-sm text-ink-2" data-testid="stats-subtitle">
              Compare swing scenes by metro and state. Tap any row for its score breakdown, busiest nights, music and styles.
            </p>
            <a href="#methodology" className="mt-1 inline-block text-xs font-semibold text-ember underline-offset-2 hover:underline">
              How we rank ↓
            </a>
          </div>
        </div>

        {error && <p className="mt-6 rounded-xl border border-line bg-card p-4 text-sm text-alert">{error}</p>}
        {!stats && !error && <p className="mt-6 text-sm text-ink-3">Loading rankings…</p>}

        {data && (
          <>
            <StatsDesktopFilters filters={filters} regions={regions} onChange={patchFilters} onState={pickState} onCity={pickCity} onClear={clearFilters} />
            <StatsMobileStrip filters={filters} regions={regions} onState={pickState} onCity={pickCity} />
          </>
        )}

        {stats && filteredVenues.length === 0 && (
          <p className="mt-6 rounded-xl border border-line bg-card p-4 text-sm text-ink-2" data-testid="stats-empty">
            No listed dances match these filters.{" "}
            <button type="button" onClick={clearFilters} className="font-semibold text-ember underline underline-offset-2">
              Clear all filters
            </button>
          </p>
        )}

        {stats && filteredVenues.length > 0 && (
          <>
            <section className="mt-5">
              <div className="flex items-center gap-1 rounded-full border border-line bg-paper-2 p-1 sm:inline-flex" role="tablist" aria-label="Ranking type">
                {(["metros", "states"] as const).map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="tab"
                    aria-selected={tab === t}
                    data-testid={"stats-tab-" + t}
                    onClick={() => {
                      setTab(t);
                      setExpanded(null);
                    }}
                    className={
                      "flex-1 rounded-full px-5 py-1.5 text-sm font-semibold capitalize transition sm:flex-none " +
                      (tab === t ? "bg-ink text-white shadow-sm" : "text-ink-2 hover:text-ink")
                    }
                  >
                    {t}
                  </button>
                ))}
              </div>

              {tab === "metros" && (
                <div className="scrollbar-none -mx-3 mt-3 flex gap-1.5 overflow-x-auto px-3 sm:mx-0 sm:flex-wrap sm:px-0" role="group" aria-label="Sort metros">
                  {METRO_SORTS.map((s) => (
                    <button
                      key={s.key}
                      type="button"
                      aria-pressed={sort === s.key}
                      data-testid={"sort-" + s.key}
                      onClick={() => {
                        setSort(s.key);
                        setExpanded(null);
                      }}
                      className={
                        "h-8 shrink-0 whitespace-nowrap rounded-full border px-3 text-xs font-semibold transition " +
                        (sort === s.key ? "border-ember bg-ember-soft text-ember-dark" : "border-line-2 bg-card text-ink-2 hover:border-ink")
                      }
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              )}

              <p className="mt-3 text-xs text-ink-3">
                {tab === "metros"
                  ? sort === "small"
                    ? "Metros with 3–8 listed venues, ranked by average quality (weekly share, live music, style breadth, beginner lessons)."
                    : "Metros with 3+ listed venues. Tap a row for the 6-pillar breakdown."
                  : "States ranked by Vitality Score. “Major Metro Only” states don't yet include smaller cities."}
              </p>

              <ol className="mt-2 overflow-hidden rounded-xl border border-line bg-card shadow-card" data-testid="leaderboard">
                {rows.map((r, i) => {
                  const id = r.scene.kind + ":" + r.scene.key;
                  return (
                    <LeaderboardRow
                      key={id}
                      scene={r.scene}
                      rank={tab === "states" ? r.scene.rank : i + 1}
                      displayScore={r.score}
                      scoreLabel={r.label}
                      expanded={expanded === id}
                      onToggle={() => setExpanded(expanded === id ? null : id)}
                    />
                  );
                })}
              </ol>
            </section>

            {tab === "metros" && stats.emergingMetros.length > 0 && (
              <section className="mt-6" data-testid="emerging">
                <h2 className="font-display text-lg font-semibold">Listed / Emerging Scenes</h2>
                <p className="text-xs text-ink-3">Scenes with only 1–2 listed venues — not yet ranked on the main leaderboard.</p>
                <ul className="mt-2 flex flex-wrap gap-1.5">
                  {stats.emergingMetros.map((m) => (
                    <li key={m.key}>
                      <a
                        href={browseUrl(m)}
                        className="inline-flex items-center gap-1 rounded-full border border-line-2 bg-card px-2.5 py-1 text-xs text-ink-2 transition hover:border-ink hover:text-ink"
                      >
                        <span className="font-semibold text-ink">{m.name}</span>
                        <span className="text-ink-3">
                          {m.stateLabel} · {m.venueCount}
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              </section>
            )}

            <SceneViewsSection />

            <section className="mt-6 flex flex-col gap-3 rounded-xl border border-ember/30 bg-ember-soft/60 p-4 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="font-display text-lg font-semibold">Missing a dance in your city?</h2>
                <p className="text-sm text-ink-2">Submit it and help your scene climb the rankings.</p>
              </div>
              <button
                type="button"
                onClick={() => setSubmitOpen(true)}
                data-testid="stats-cta-submit"
                className="inline-flex h-10 shrink-0 items-center justify-center gap-1.5 rounded-full bg-ember px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-ember-dark"
              >
                <Plus className="size-4" strokeWidth={2.5} /> Submit a Dance
              </button>
            </section>
          </>
        )}

        <footer id="methodology" className="mt-8 scroll-mt-16 rounded-xl border border-line bg-card/70 p-4" data-testid="methodology">
          <h2 className="text-xs font-semibold uppercase tracking-wide text-ink-3">Methodology &amp; Ranking Criteria</h2>
          <div className="mt-2 space-y-2 text-xs leading-relaxed text-ink-3">
            <p>
              Each scene (metro or state) earns a <strong className="font-semibold text-ink-2">Scene Vitality Score out of 100</strong>{" "}
              across six pillars:
            </p>
            <ol className="list-decimal space-y-1 pl-4">
              <li>
                <strong className="font-semibold text-ink-2">Weekly Rhythm &amp; Volume (25 pts):</strong> estimated dance nights per
                month (weekly = 4.33 × nights per week; monthly = number of monthly occurrences; select dates = 0.5), log-scaled so it
                tops out around 60 nights/month for metros and 160 for states.
              </li>
              <li>
                <strong className="font-semibold text-ink-2">Live Music &amp; Bands (20 pts):</strong> 10 pts for the share of venues
                with live music (live band = 1.0, both = 0.6, DJ = 0) plus 10 pts for active verified bands, log-scaled (cap 10 bands
                for metros, 25 for states).
              </li>
              <li>
                <strong className="font-semibold text-ink-2">Days-of-Week Coverage (15 pts):</strong> each night of the week scores 1.0
                with a weekly dance, 0.5 with only a monthly dance; summed over 7 nights.
              </li>
              <li>
                <strong className="font-semibold text-ink-2">Style Diversity (15 pts):</strong> how many of the 6 core styles (Lindy Hop,
                East Coast Swing, West Coast Swing, Balboa, Blues, Country Swing) are offered.
              </li>
              <li>
                <strong className="font-semibold text-ink-2">Scale &amp; Venue Footprint (15 pts):</strong> venue sizes weighted large =
                3, medium = 2, small = 1, log-scaled (cap 35 for metros, 90 for states).
              </li>
              <li>
                <strong className="font-semibold text-ink-2">Beginner-Friendliness (10 pts):</strong> share of venues offering a
                beginner lesson.
              </li>
            </ol>
            <p>
              Volume-based pillars use logarithmic scaling (diminishing returns), so huge metros don't win on raw count alone and each
              additional dance night matters most for smaller scenes.
            </p>
            <p>
              <strong className="font-semibold text-ink-2">Minimum threshold:</strong> only metros with at least 3 verified venues are
              ranked on the main leaderboard. Towns with 1–2 listed venues appear under “Listed / Emerging Scenes.” Small-Scene
              Standouts ranks metros with 3–8 venues on average quality (weekly share, live-music share, style breadth, beginner
              lessons) instead of volume.
            </p>
            <p>
              Metros group neighbouring cities into one scene (e.g. Washington, DC spans DC, MD and VA; Dallas–Fort Worth bands listed
              as “DFW” count toward Dallas-Fort Worth).
            </p>
            <p>
              Rankings reflect verified recurring socials and active bands currently listed in SwingDanceSpot (not unverified pop-ups
              or closed nights). States marked 'Major Metro Only' do not yet include smaller cities outside their primary metro.
            </p>
          </div>
        </footer>
        <p className="mt-4 flex items-center justify-center gap-1.5 text-xs text-ink-3">
          <span>Follow SwingDanceSpot on X:</span>
          <a
            href={X_PROFILE_URL}
            target="_blank"
            rel="noopener noreferrer"
            aria-label="SwingDanceSpot on X"
            data-testid="stats-x-link"
            className="inline-flex items-center gap-1 font-semibold text-ink-2 hover:text-ink hover:underline"
          >
            <XLogo className="size-3" />
            @SwingDanceSpot
          </a>
        </p>
      </main>

      <StatsFilterSheet
        open={sheetOpen}
        onClose={() => setSheetOpen(false)}
        filters={filters}
        regions={regions}
        onChange={patchFilters}
        onState={pickState}
        onCity={pickCity}
        onClear={clearFilters}
        resultLabel={"Show " + (tab === "states" ? (stats?.states.length ?? 0) + " states" : (stats?.metros.length ?? 0) + " metros")}
      />

      <SubmitDanceModal open={submitOpen} onClose={() => setSubmitOpen(false)} onSubmit={submitDance} />
    </div>
  );
}

interface SceneViewCount {
  key: string;
  label: string;
  state: string;
  views: number;
}

interface SceneViewsData {
  windowDays: number;
  states: SceneViewCount[];
  cities: SceneViewCount[];
  totalStateViews: number;
  totalCityViews: number;
}

function ViewsList({ title, rows, empty }: { title: string; rows: SceneViewCount[]; empty: string }) {
  return (
    <div className="min-w-0 flex-1">
      <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-3">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-2 text-xs text-ink-3">{empty}</p>
      ) : (
        <ol className="mt-2 divide-y divide-line">
          {rows.slice(0, 10).map((r, i) => (
            <li key={r.key} className="flex items-center justify-between gap-3 py-1.5 text-sm">
              <span className="min-w-0 truncate text-ink-2">
                <span className="mr-2 text-xs text-ink-3">{i + 1}.</span>
                {r.label}
              </span>
              <span className="shrink-0 font-semibold tabular-nums text-ink">
                {r.views.toLocaleString()} {r.views === 1 ? "view" : "views"}
              </span>
            </li>
          ))}
        </ol>
      )}
    </div>
  );
}

/**
 * Rolling 30-day state & city views (state/city guide page hits + main-map filter selections).
 * Display only — these counts do not affect the Scene Vitality Score.
 */
function SceneViewsSection() {
  const [views, setViews] = useState<SceneViewsData | null>(null);
  useEffect(() => {
    let cancelled = false;
    fetch("/api/stats/views")
      .then((r) => (r.ok ? (r.json() as Promise<SceneViewsData>) : null))
      .then((d) => !cancelled && d && setViews(d))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);
  if (!views) return null;
  return (
    <section className="mt-6 rounded-xl border border-line bg-card p-4" data-testid="scene-views-30d" aria-label="State and city views, last 30 days">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg font-semibold">State &amp; City Views · Last 30 Days</h2>
        <span className="text-xs text-ink-3">
          {views.totalStateViews.toLocaleString()} state · {views.totalCityViews.toLocaleString()} city views
        </span>
      </div>
      <p className="mt-1 text-xs text-ink-3">
        Visits to state and city guide pages plus state and city selections on the map, counted once per visitor per hour.
        Shown for interest only — not part of the ranking score.
      </p>
      <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:gap-8">
        <ViewsList title="States" rows={views.states} empty="No state views recorded in the last 30 days yet." />
        <ViewsList title="Cities" rows={views.cities} empty="No city views recorded in the last 30 days yet." />
      </div>
    </section>
  );
}
