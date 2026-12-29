import { Info } from "lucide-react";
import { activeNotice } from "../../shared/notice";
import type { CentralNow } from "../../shared/schedule";
import type { VenueRecord } from "../../shared/types";

export function VenueNotice({ venue, now, className = "" }: { venue: VenueRecord; now: CentralNow; className?: string }) {
  const notice = activeNotice(venue, now);
  if (!notice) return null;
  return (
    <div
      role="note"
      data-testid="venue-notice"
      className={`flex gap-2 rounded-xl border border-mustard/40 bg-mustard-soft px-3 py-2 text-sm font-semibold leading-snug text-[#7a5410] ${className}`}
    >
      <Info className="mt-[2px] size-4 shrink-0" aria-hidden="true" />
      <span className="min-w-0">{notice}</span>
    </div>
  );
}
