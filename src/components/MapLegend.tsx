import { ChevronDown, Layers } from "lucide-react";
import { useState } from "react";
import { MusicDot } from "./Badges";

interface MapLegendProps {
  dateActive: boolean;
  inactiveMode: "dim" | "hide";
  onInactiveModeChange: (mode: "dim" | "hide") => void;
}

export function MapLegend({ dateActive, inactiveMode, onInactiveModeChange }: MapLegendProps) {
  const [open, setOpen] = useState(() => typeof window === "undefined" || window.innerWidth >= 768);

  return (
    <div
      className={`absolute bottom-[5.25rem] left-3 z-[1000] max-w-[calc(100%-5rem)] rounded-2xl border border-line bg-card/95 text-xs shadow-[var(--shadow-pop)] backdrop-blur md:bottom-6 md:left-4 ${
        open ? "w-[228px]" : "w-auto"
      }`}
    >
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="flex w-full items-center gap-2 px-3 py-2.5 text-left font-semibold"
        aria-expanded={open}
      >
        <Layers className="size-3.5 text-ink-3" />
        <span className="flex-1 pr-1">Map key</span>
        <ChevronDown className={`size-3.5 text-ink-3 transition ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="space-y-3 border-t border-line px-3 pb-3 pt-2.5">
          <div>
            <div className="eyebrow mb-1.5">Pin size = venue size</div>
            <div className="flex items-end gap-3 text-ink-2">
              {[
                ["Large", 18],
                ["Medium", 14],
                ["Small", 10],
              ].map(([label, size]) => (
                <span key={label} className="flex items-center gap-1.5">
                  <span
                    className="inline-block rounded-full border-2 border-white bg-ink-2 shadow-[0_0_0_1px_rgb(30_26_22/0.3)]"
                    style={{ width: size as number, height: size as number }}
                  />
                  {label}
                </span>
              ))}
            </div>
          </div>
          <div>
            <div className="eyebrow mb-1.5">Music</div>
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-ink-2">
              <span className="flex items-center gap-1.5">
                <MusicDot type="live_band" className="size-3" /> Live band
              </span>
              <span className="flex items-center gap-1.5">
                <MusicDot type="dj" className="size-3" /> DJ
              </span>
              <span className="flex items-center gap-1.5">
                <MusicDot type="both" className="size-3" /> Both
              </span>
            </div>
          </div>
          <div className="space-y-1 text-ink-2">
            <div className="flex items-center gap-2 font-medium text-[#7A4F01]">
              <span className="grid size-4 place-items-center rounded-full border border-white bg-[#C4820E] text-[9px] text-white shadow-xs">★</span>
              Special event (NYE / holiday)
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-block size-3 rounded-full border-2 border-dashed border-mustard bg-ink-3" />
              Select dates — check calendar
            </div>
            <div className="flex items-center gap-2">
              <span className="inline-block size-3 rounded-full bg-ink-3 outline-2 outline-offset-2 outline-dashed outline-sage" />
              Community submitted
            </div>
          </div>
          {dateActive && (
            <div>
              <div className="eyebrow mb-1.5">Not dancing on your dates</div>
              <div className="inline-flex rounded-full bg-paper-2 p-0.5" role="radiogroup" aria-label="Inactive venues">
                {(["dim", "hide"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    role="radio"
                    aria-checked={inactiveMode === mode}
                    data-testid={`inactive-${mode}`}
                    onClick={() => onInactiveModeChange(mode)}
                    className={`rounded-full px-3 py-1 font-semibold transition ${
                      inactiveMode === mode ? "bg-ink text-white" : "text-ink-2 hover:text-ink"
                    }`}
                  >
                    {mode === "dim" ? "Dim" : "Hide"}
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
