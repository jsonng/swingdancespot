import { CalendarDays, Check, ChevronDown, GraduationCap, Loader2, LocateFixed, Music, X } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { DayPicker } from "react-day-picker";
import "react-day-picker/style.css";
import { DANCE_STYLES, MUSIC_TYPES, SIZE_TIERS } from "../../shared/constants";
import {
  civilToLocalDate,
  formatRange,
  formatShortDate,
  localDateToCivil,
  weekendRange,
  type CentralNow,
} from "../../shared/schedule";
import type { RegionsResponse } from "../../shared/types";
import type { FilterState } from "../lib/filters";
import { metroOptions, metroShortName } from "../lib/regions";
import { MusicDot } from "./Badges";

interface MobileFilterSheetProps {
  open: boolean;
  onClose: () => void;
  filters: FilterState;
  now: CentralNow;
  onChange: (patch: Partial<FilterState>) => void;
  regions: RegionsResponse;
  onState: (state: string | null) => void;
  onMetro: (metro: { name: string; state: string } | null) => void;
  onNearMe: () => void;
  nearMeStatus: "idle" | "locating" | "active";
  onClearAll: () => void;
  view: "venues" | "bands";
  resultCount: number;
}

function pill(active: boolean): string {
  return `inline-flex min-h-[40px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 py-2 text-sm font-semibold transition ${
    active ? "border-ink bg-ink text-white" : "border-line-2 bg-card text-ink-2 hover:border-ink-3 hover:text-ink"
  }`;
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="border-b border-line px-5 py-4 last:border-b-0">
      <h3 className="mb-2.5 text-[13px] font-bold uppercase tracking-wide text-ink-3">{title}</h3>
      {children}
    </section>
  );
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-");

/** Slide-up bottom sheet with every filter, used on screens < 1024px. */
export function MobileFilterSheet(props: MobileFilterSheetProps) {
  const { open, onClose, filters, now, onChange, regions, onState, onMetro, onNearMe, nearMeStatus } = props;
  const [showCalendar, setShowCalendar] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    setShowCalendar(filters.dateMode === "date");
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
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  if (!open || typeof document === "undefined") return null;

  const metros = metroOptions(regions, filters.state);
  const today = civilToLocalDate(now.date);
  const areaActive = Boolean(filters.bounds);
  const toggle = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);
  const noun = props.view === "bands" ? "band" : "venue";

  const dateLabel =
    filters.dateMode === "date" && filters.date
      ? formatShortDate(filters.date)
      : filters.dateMode === "range" && filters.range
        ? formatRange(filters.range)
        : "Pick a date";

  return createPortal(
    <div className="fixed inset-0 z-[1400] lg:hidden" data-testid="filter-sheet">
      <button
        type="button"
        aria-label="Close filters"
        tabIndex={-1}
        onClick={onClose}
        className="absolute inset-0 bg-ink/45 backdrop-blur-[1px]"
      />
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
            data-testid="close-filters"
            aria-label="Close filters"
            className="grid size-9 place-items-center rounded-full bg-paper-2 text-ink-2 hover:text-ink"
          >
            <X className="size-4" />
          </button>
        </div>

        <div className="scroll-thin min-h-0 flex-1 overflow-y-auto overscroll-contain">
          <Section title="When">
            <div className="flex flex-wrap gap-2">
              {(
                [
                  ["any", "Any day"],
                  ["tonight", "Tonight"],
                  ["weekend", "This weekend"],
                ] as const
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  data-testid={`sheet-date-${mode}`}
                  aria-pressed={filters.dateMode === mode}
                  onClick={() => {
                    onChange({ dateMode: mode });
                    setShowCalendar(false);
                  }}
                  className={pill(filters.dateMode === mode)}
                  title={mode === "weekend" ? formatRange(weekendRange(now)) : undefined}
                >
                  {label}
                </button>
              ))}
              <button
                type="button"
                data-testid="sheet-date-pick"
                aria-pressed={filters.dateMode === "date" || filters.dateMode === "range"}
                aria-expanded={showCalendar}
                onClick={() => setShowCalendar((v) => !v)}
                className={pill(filters.dateMode === "date" || filters.dateMode === "range")}
              >
                <CalendarDays className="size-4" />
                {dateLabel}
              </button>
            </div>
            {showCalendar && (
              <div className="mt-3 flex justify-center rounded-2xl border border-line bg-card p-2" data-testid="sheet-calendar">
                <DayPicker
                  className="swing-daypicker"
                  mode="single"
                  today={today}
                  defaultMonth={filters.date ? civilToLocalDate(filters.date) : today}
                  selected={filters.date ? civilToLocalDate(filters.date) : undefined}
                  disabled={{ before: today }}
                  onSelect={(day) => {
                    if (!day) return;
                    onChange({ dateMode: "date", date: localDateToCivil(day) });
                  }}
                />
              </div>
            )}
          </Section>

          <Section title="Location">
            <div className="flex flex-wrap items-center gap-2">
              <label className="relative inline-flex shrink-0 items-center">
                <span className="sr-only">State</span>
                <select
                  data-testid="sheet-state-select"
                  aria-label="Filter by state"
                  value={filters.state ?? ""}
                  onChange={(e) => onState(e.target.value || null)}
                  className={`h-10 shrink-0 appearance-none rounded-full border py-0 pl-3.5 pr-9 text-sm font-semibold outline-none ${
                    filters.state && !areaActive ? "border-ember bg-ember text-white" : "border-line-2 bg-card text-ink"
                  }`}
                >
                  <option value="">All USA ({regions.totalVenues})</option>
                  {regions.states.map((s) => (
                    <option key={s.code} value={s.code}>
                      {s.name} ({s.count})
                    </option>
                  ))}
                </select>
                <ChevronDown
                  className={`pointer-events-none absolute right-3 size-4 ${filters.state && !areaActive ? "text-white" : "text-ink-3"}`}
                />
              </label>
              <button
                type="button"
                data-testid="sheet-near-me"
                aria-pressed={nearMeStatus === "active"}
                onClick={onNearMe}
                disabled={nearMeStatus === "locating"}
                className={`inline-flex h-10 shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border px-3.5 text-sm font-semibold transition ${
                  nearMeStatus === "active" ? "border-ocean bg-ocean text-white" : "border-line-2 bg-card text-ink-2"
                }`}
              >
                {nearMeStatus === "locating" ? <Loader2 className="size-4 animate-spin" /> : <LocateFixed className="size-4" />}
                Near me
              </button>
            </div>
            {metros.length > 0 && (
              <div className="mt-3">
                <p className="mb-1.5 text-[11px] font-semibold uppercase tracking-wide text-ink-3">
                  {filters.state ? "Metros" : "Top metros"}
                </p>
                <div className="flex flex-wrap gap-2" role="group" aria-label="Jump to a metro">
                  {metros.map((m) => {
                    const active = filters.metro === m.name && (filters.metroState ?? filters.state) === m.state && !areaActive;
                    return (
                      <button
                        key={`${m.state}|${m.name}`}
                        type="button"
                        data-testid={`sheet-metro-${m.state}-${slug(m.name)}`}
                        aria-pressed={active}
                        onClick={() => onMetro(active ? null : { name: m.name, state: m.state })}
                        className={pill(active)}
                      >
                        {metroShortName(m.name)}
                        {!filters.state && regions.states.length > 1 ? <span className="opacity-70">, {m.state}</span> : null}
                        <span className={`text-[11px] ${active ? "text-white/80" : "text-ink-3"}`}>{m.count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </Section>

          <Section title="Dance style">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Dance style">
              {DANCE_STYLES.map((s) => {
                const on = filters.styles.includes(s);
                return (
                  <button
                    key={s}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    data-testid={`sheet-style-${slug(s)}`}
                    onClick={() => onChange({ styles: toggle(filters.styles, s) })}
                    className={pill(on)}
                  >
                    {on && <Check className="size-3.5" strokeWidth={3} />}
                    {s}
                  </button>
                );
              })}
            </div>
          </Section>

          <Section title="Music">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Music">
              {MUSIC_TYPES.map((m) => {
                const on = filters.music.includes(m.value);
                return (
                  <button
                    key={m.value}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    data-testid={`sheet-music-${m.value}`}
                    onClick={() => onChange({ music: toggle(filters.music, m.value) })}
                    className={pill(on)}
                  >
                    <MusicDot type={m.value} className="size-3" />
                    {m.label}
                  </button>
                );
              })}
            </div>
            <p className="mt-2 text-xs text-ink-3">Live Band and DJ also include nights that feature both.</p>
          </Section>

          <Section title="Venue size">
            <div className="flex flex-wrap gap-2" role="group" aria-label="Venue size">
              {SIZE_TIERS.map((s) => {
                const on = filters.sizes.includes(s.value);
                return (
                  <button
                    key={s.value}
                    type="button"
                    role="checkbox"
                    aria-checked={on}
                    data-testid={`sheet-size-${s.value}`}
                    onClick={() => onChange({ sizes: toggle(filters.sizes, s.value) })}
                    className={pill(on)}
                  >
                    {s.label}
                    {s.hint && <span className={`text-xs font-normal ${on ? "text-white/75" : "text-ink-3"}`}>{s.hint}</span>}
                  </button>
                );
              })}
            </div>
          </Section>

          <Section title="College">
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                role="switch"
                aria-checked={filters.college}
                data-testid="sheet-college"
                onClick={() => onChange({ college: !filters.college })}
                className={pill(filters.college)}
              >
                {filters.college ? <Check className="size-3.5" strokeWidth={3} /> : <GraduationCap className="size-4" />}
                College clubs
              </button>
            </div>
          </Section>
        </div>

        <div className="flex shrink-0 items-center justify-between gap-3 border-t border-line bg-paper px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3">
          <button
            type="button"
            onClick={props.onClearAll}
            data-testid="sheet-clear-all"
            className="rounded-full px-2 py-2 text-sm font-semibold text-ink underline underline-offset-4 hover:text-ember"
          >
            Clear all
          </button>
          <button
            type="button"
            onClick={onClose}
            data-testid="sheet-show-results"
            className="inline-flex h-11 items-center gap-1.5 rounded-full bg-ember px-5 text-sm font-semibold text-white shadow-sm hover:bg-ember-dark"
          >
            {props.view === "bands" && <Music className="size-4" />}
            Show {props.resultCount} {noun}
            {props.resultCount === 1 ? "" : "s"}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
