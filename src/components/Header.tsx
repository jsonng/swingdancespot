import { Mail, Plus, Search, X } from "lucide-react";
import type { ReactNode } from "react";
import { BrandLogo } from "./BrandLogo";

function Logo() {
  return (
    <a href="/" className="flex shrink-0 items-center gap-2.5" aria-label="SwingDanceSpot home">
      <BrandLogo className="h-[38px] w-auto drop-shadow-sm" />
      <span className="leading-none">
        <span className="block whitespace-nowrap font-display text-[19px] min-[375px]:text-[21px] sm:text-[22px] font-semibold italic tracking-tight">
          SwingDance<span className="not-italic text-ember">Spot</span>
        </span>
        <span className="mt-0.5 block whitespace-nowrap text-[10px] font-medium tracking-wide text-ink-3 sm:text-[11px]">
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
}: {
  value: string;
  onChange: (value: string) => void;
  className?: string;
}) {
  return (
    <label className={`relative flex items-center ${className}`}>
      <span className="sr-only">Search venues, cities, organizers or bands</span>
      <Search className="pointer-events-none absolute left-3 size-4 text-ink-3" />
      <input
        type="search"
        value={value}
        data-testid="search"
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
}

export function Header({ query, onQuery, dateControls, filterBar, onSubmitDance, onContact }: HeaderProps) {
  return (
    <header className="relative z-30 shrink-0 border-b border-line bg-paper">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 pb-2.5 pt-3 lg:gap-x-3 lg:px-4">
        <div className="order-1">
          <Logo />
        </div>
        <div className="scrollbar-none order-4 -mx-4 w-[calc(100%+2rem)] overflow-x-auto px-4 xl:order-2 xl:mx-0 xl:w-auto xl:px-0">
          {dateControls}
        </div>
        <SearchBox
          value={query}
          onChange={onQuery}
          className="order-3 w-full md:order-2 md:ml-auto md:w-auto md:max-w-sm md:flex-1 xl:order-3"
        />
        <button
          type="button"
          onClick={onContact}
          data-testid="open-contact"
          aria-label="Contact SwingDanceSpot"
          className="order-2 ml-auto inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full border border-line-2 bg-card px-3 text-sm font-semibold text-ink-2 transition hover:border-ink hover:text-ink md:order-3 md:px-3.5 xl:order-4"
        >
          <Mail className="size-4" />
          <span className="hidden sm:inline">Contact</span>
        </button>
        <button
          type="button"
          onClick={onSubmitDance}
          data-testid="open-submit"
          className="order-2 inline-flex h-10 shrink-0 items-center gap-1.5 rounded-full bg-ember px-4 text-sm font-semibold text-white shadow-sm transition hover:bg-ember-dark md:order-3 xl:order-4"
        >
          <Plus className="size-4" strokeWidth={2.5} />
          <span className="hidden sm:inline">Submit a Dance</span>
          <span className="sm:hidden">Add</span>
        </button>
      </div>
      <div className="border-t border-line/70">{filterBar}</div>
    </header>
  );
}
