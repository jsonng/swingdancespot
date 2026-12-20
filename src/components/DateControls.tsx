import { CalendarDays, CalendarRange } from "lucide-react";
import { useRef, useState } from "react";
import { DayPicker, type DateRange as PickerRange } from "react-day-picker";
import "react-day-picker/style.css";
import {
  addDays,
  civilToLocalDate,
  formatMonthDay,
  formatRange,
  formatShortDate,
  localDateToCivil,
  weekendRange,
  type CentralNow,
} from "../../shared/schedule";
import type { DateMode, FilterState } from "../lib/filters";
import { Popover } from "./Popover";

interface DateControlsProps {
  filters: FilterState;
  now: CentralNow;
  onChange: (patch: Partial<FilterState>) => void;
}

function segmentClass(active: boolean): string {
  return `inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-3 py-1.5 text-sm font-semibold transition ${
    active ? "bg-ink text-white shadow-sm" : "text-ink-2 hover:bg-card hover:text-ink"
  }`;
}

export function DateControls({ filters, now, onChange }: DateControlsProps) {
  const dateRef = useRef<HTMLButtonElement>(null);
  const rangeRef = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState<"date" | "range" | null>(null);
  const [draft, setDraft] = useState<PickerRange | undefined>();
  const today = civilToLocalDate(now.date);
  const weekend = weekendRange(now);

  const setMode = (dateMode: DateMode) => onChange({ dateMode });

  const openRange = () => {
    setDraft(
      filters.range
        ? { from: civilToLocalDate(filters.range.from), to: civilToLocalDate(filters.range.to) }
        : undefined,
    );
    setOpen(open === "range" ? null : "range");
  };

  const applyRange = (range: PickerRange | undefined) => {
    if (!range?.from) return;
    const from = localDateToCivil(range.from);
    const to = localDateToCivil(range.to ?? range.from);
    onChange({ dateMode: "range", range: from <= to ? { from, to } : { from: to, to: from } });
    setOpen(null);
  };

  const presets = [
    { label: "Next 7 days", from: now.date, to: addDays(now.date, 6) },
    { label: "Next 14 days", from: now.date, to: addDays(now.date, 13) },
    { label: "Next 30 days", from: now.date, to: addDays(now.date, 29) },
  ];

  const wide = typeof window !== "undefined" && window.innerWidth >= 720;

  return (
    <div
      className="flex w-max items-center gap-0.5 rounded-full border border-line bg-paper-2 p-1"
      role="group"
      aria-label="When do you want to dance?"
      data-testid="date-controls"
    >
      <button type="button" className={segmentClass(filters.dateMode === "any")} onClick={() => setMode("any")}>
        Any day
      </button>
      <button
        type="button"
        className={segmentClass(filters.dateMode === "tonight")}
        onClick={() => setMode("tonight")}
        title={formatShortDate(now.date)}
      >
        Tonight
      </button>
      <button
        type="button"
        className={segmentClass(filters.dateMode === "weekend")}
        onClick={() => setMode("weekend")}
        title={formatRange(weekend)}
      >
        This weekend
      </button>
      <button
        ref={dateRef}
        type="button"
        data-testid="date-picker-button"
        className={segmentClass(filters.dateMode === "date")}
        onClick={() => setOpen(open === "date" ? null : "date")}
        aria-haspopup="dialog"
        aria-expanded={open === "date"}
      >
        <CalendarDays className="size-4" />
        {filters.dateMode === "date" && filters.date ? formatShortDate(filters.date) : "Date"}
      </button>
      <button
        ref={rangeRef}
        type="button"
        data-testid="range-picker-button"
        className={segmentClass(filters.dateMode === "range")}
        onClick={openRange}
        aria-haspopup="dialog"
        aria-expanded={open === "range"}
      >
        <CalendarRange className="size-4" />
        {filters.dateMode === "range" && filters.range
          ? filters.range.from === filters.range.to
            ? formatMonthDay(filters.range.from)
            : `${formatMonthDay(filters.range.from)} – ${formatMonthDay(filters.range.to)}`
          : "Range"}
      </button>

      <Popover open={open === "date"} onClose={() => setOpen(null)} anchorRef={dateRef} label="Pick a date">
        <div className="p-3" data-testid="date-popover">
          <div className="eyebrow px-1 pb-1">Pick a night</div>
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
              setOpen(null);
            }}
          />
          <p className="px-1 pt-1 text-xs text-ink-3">Dates follow the selected state's time zone (or your own for All USA).</p>
        </div>
      </Popover>

      <Popover open={open === "range"} onClose={() => setOpen(null)} anchorRef={rangeRef} label="Pick a date range">
        <div className="p-3" data-testid="range-popover">
          <div className="flex flex-wrap gap-1.5 px-1 pb-2">
            {presets.map((p) => (
              <button
                key={p.label}
                type="button"
                className="rounded-full border border-line px-3 py-1 text-xs font-semibold text-ink-2 hover:border-ink hover:text-ink"
                onClick={() => applyRange({ from: civilToLocalDate(p.from), to: civilToLocalDate(p.to) })}
              >
                {p.label}
              </button>
            ))}
          </div>
          <DayPicker
            className="swing-daypicker"
            mode="range"
            today={today}
            numberOfMonths={wide ? 2 : 1}
            defaultMonth={draft?.from ?? today}
            selected={draft}
            disabled={{ before: today }}
            onSelect={setDraft}
          />
          <div className="flex items-center justify-between gap-3 border-t border-line px-1 pt-3">
            <span className="text-xs text-ink-3">
              {draft?.from
                ? formatRange({
                    from: localDateToCivil(draft.from),
                    to: localDateToCivil(draft.to ?? draft.from),
                  })
                : "Choose a start and end date"}
            </span>
            <button
              type="button"
              data-testid="apply-range"
              disabled={!draft?.from}
              onClick={() => applyRange(draft)}
              className="rounded-full bg-ink px-4 py-1.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              Apply
            </button>
          </div>
        </div>
      </Popover>
    </div>
  );
}
