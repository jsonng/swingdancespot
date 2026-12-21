import { BarChart3, Mail, Plus, Search, SlidersHorizontal, Star, X } from "lucide-react";
import type { MouseEvent as ReactMouseEvent, ReactNode } from "react";
import { BrandLogo } from "./BrandLogo";

/** Client-side navigation to /stats (keeps Back/Forward working); modified clicks fall back to a normal link. */
function goToStats(event: ReactMouseEvent<HTMLAnchorElement>) {
  if (event.metaKey || event.ctrlKey || event.shiftKey || event.button !== 0) return;
  event.preventDefault();
  window.history.pushState({ swingdancespotPage: "stats" }, "", "/stats");
  window.dispatchEvent(new PopStateEvent("popstate"));
}

function Logo() {
  return (
    <a href="/" className="flex shrink-0 items-center gap-2.5" aria-label="SwingDanceSpot home">
      <BrandLogo className="h-8 w-auto drop-shadow-sm lg:h-[38px]" />
      <span className="leading-none">
        <span className="block whitespace-nowrap font-display text-[19px] min-[375px]:text-[21px] sm:text-[22px] font-semibold italic tracking-tight">
          SwingDance<span className="not-italic text-ember">Spot</span>
        </span>
        <span className="mt-0.5 hidden whitespace-nowrap text-[10px] sm:block font-medium tracking-wide text-ink-3 sm:text-[11px]">
          Swing dancing across the USA
        </span>
      </span>
    </a>
  );
}

export function SearchBox({
  value,
  onChange,
  className = "",
  testId = "search",
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
  testId?: string;
}) {
  return (
    <label className={`relative flex items-center ${className}`}>
      <span className="sr-only">Search venues, cities, organizers or bands</span>
      <Search className="pointer-events-none absolute left-3 size-4 text-ink-3" />
      <input
        type="search"
        value={value}
        data-testid={testId}
        onChange={(event) => onChange(event.target.value)}
        placeholder="Search venue, city, band…"
        className={`h-10 w-full rounded-full border border-line-2 bg-card pl-9 ${value ? "pr-9" : "pr-2"} text-sm outline-none transition placeholder:text-ink-3/80 focus:border-ink focus:shadow-[0_0_0_3px_rgb(30_26_22/0.08)] [&::-webkit-search-cancel-button]:hidden`}
      />
      {value && (
        <button
          type="button"
          onClick={() => onChange("")}
          className="absolute right-2 grid size-6 place-items-center rounded-full text-ink-3 hover:bg-paper-2 hover:text-ink"
          aria-label="Clear search"
        >
          <X className="size-3.5" />
        </button>
      )}
    </label>
  );
}

interface HeaderProps {
  query: string;
  onQuery: (value: string) => void;
  dateControls: ReactNode;
  filterBar: ReactNode;
  onSubmitDance: () => void;
  onContact: () => void;
  eventCount?: number;
  eventsActive?: boolean;
  onOpenEvents?: () => void;
  /** Mobile (< lg) Filters button: active filter count + open handler. */
  filterCount?: number;
  onOpenFilters?: () => void;
}

export function MobileFiltersButton({ count, onClick }: { count: number; onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="open-filters"
      aria-haspopup="dialog"
      aria-label={count > 0 ? `Filters, ${count} active` : "Filters"}
      className={`inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border px-3.5 text-sm font-semibold transition ${
        count > 0 ? "border-ink bg-ink text-white" : "border-line-2 bg-card text-ink hover:border-ink"
      }`}
    >
      <SlidersHorizontal className="size-4" />
      Filters
      {count > 0 && (
        <span
          data-testid="filters-badge"
          className="grid h-5 min-w-5 place-items-center rounded-full bg-ember px-1.5 text-[11px] font-bold leading-none text-white"
        >
          {count}
        </span>
      )}
    </button>
  );
}

export function Header({ query, onQuery, dateControls, filterBar, onSubmitDance, onContact, eventCount = 0, eventsActive = false, onOpenEvents, filterCount = 0, onOpenFilters }: HeaderProps) {
  return (
    <header className="relative z-30 shrink-0 border-b border-line bg-paper">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-2 px-4 py-2 lg:gap-x-3 lg:px-4 lg:pb-2.5 lg:pt-3">
        <div className="order-1">
          <Logo />
        </div>
        <div className="scrollbar-none order-4 -mx-4 hidden w-[calc(100%+2rem)] overflow-x-auto px-4 lg:block xl:order-2 xl:mx-0 xl:w-auto xl:px-0">
          {dateControls}
        </div>
        <SearchBox
          value={query}
          onChange={onQuery}
          className="order-3 hidden w-full lg:order-2 lg:ml-auto lg:flex lg:w-auto lg:max-w-sm lg:flex-1 xl:order-3"
        />
        {onOpenEvents && eventCount > 0 && (
          <button
            type="button"
            onClick={onOpenEvents}
            data-testid="header-events-pill"
            aria-pressed={eventsActive}
            className={`order-2 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full border px-3 text-sm font-semibold transition lg:h-10 lg:px-3.5 md:order-3 xl:order-4 ${
              eventsActive
                ? "border-[#A66E08] bg-[#C4820E] text-white shadow-xs"
                : "border-mustard/70 bg-mustard-soft text-[#7A4F01] hover:border-[#C4820E] hover:bg-[#f7e3b2]"
            }`}
          >
            <Star className={`size-3.5 ${eventsActive ? "fill-white text-white" : "fill-[#C4820E] text-[#C4820E]"}`} />
            <span>Events</span>
            <span
              className={`grid h-5 min-w-5 place-items-center rounded-full px-1.5 text-[11px] font-bold leading-none ${
                eventsActive ? "bg-white/25 text-white" : "bg-[#C4820E] text-white"
              }`}
            >
              {eventCount}
            </span>
          </button>
        )}
        <a
          href="/stats"
          data-testid="open-stats"
          aria-label="Swing scene rankings and stats"
          onClick={goToStats}
          className="order-2 lg:ml-auto hidden h-9 shrink-0 items-center gap-1.5 rounded-full border border-line-2 bg-card px-2.5 lg:inline-flex lg:h-10 lg:px-3.5 text-sm font-semibold text-ink-2 transition hover:border-ink hover:text-ink md:order-3 md:px-3.5 lg:h-10 xl:order-4"
        >
          <BarChart3 className="size-4" />
          <span className="hidden lg:inline">Stats</span>
        </a>
        <button
          type="button"
          onClick={onContact}
          data-testid="open-contact"
          aria-label="Contact SwingDanceSpot"
          className="order-2 ml-auto inline-flex h-9 shrink-0 lg:h-10 items-center gap-1.5 rounded-full border border-line-2 bg-card px-3 text-sm font-semibold text-ink-2 transition hover:border-ink hover:text-ink md:order-3 md:px-3.5 xl:order-4"
        >
          <Mail className="size-4" />
          <span className="hidden sm:inline">Contact</span>
        </button>
        <button
          type="button"
          onClick={onSubmitDance}
          data-testid="open-submit"
          className="order-2 inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-ember px-3.5 lg:h-10 lg:px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-ember-dark md:order-3 xl:order-4"
        >
          <Plus className="size-4" strokeWidth={2.5} />
          <span className="hidden sm:inline">Submit a Dance</span>
          <span className="sm:hidden">Add</span>
        </button>
      </div>
      <div className="flex items-center gap-2 px-4 pb-2 lg:hidden" data-testid="mobile-search-row">
        <SearchBox value={query} onChange={onQuery} testId="mobile-search" className="min-w-0 flex-1" />
        <a
          href="/stats"
          data-testid="open-stats-mobile"
          aria-label="Swing scene rankings and stats"
          onClick={goToStats}
          className="grid size-10 shrink-0 place-items-center rounded-full border border-line-2 bg-card text-ink-2 transition hover:border-ink hover:text-ink"
        >
          <BarChart3 className="size-4" />
        </a>
        {onOpenFilters && <MobileFiltersButton count={filterCount} onClick={onOpenFilters} />}
      </div>
      <div className="border-t border-line/70">{filterBar}</div>
    </header>
  );
}
