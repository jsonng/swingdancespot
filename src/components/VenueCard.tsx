import { CalendarClock, CirclePlay, Music, GraduationCap, MapPin, Star, Ticket } from "lucide-react";
import { memo } from "react";
import { WEEKDAY_SHORT } from "../../shared/constants";
import {
  holidayName,
  isSemesterBased,
  lessonStartLabel,
  occurrenceLabel,
  nowForVenue,
  type CentralNow,
} from "../../shared/schedule";
import { isCollegeClub } from "../../shared/venue-utils";
import type { SpecialEvent } from "../../shared/types";
import type { VenueResult } from "../lib/filters";
import { eventBadgeLabel } from "./SpecialEventsList";
import { cityState } from "../lib/regions";
import { BeginnerBadge, CommunityBadge, MusicBadge, SizeBadge, StyleTags } from "./Badges";
import { ConfirmButton, TagChip, type CommunityActions } from "./Community";
import { headlineReport, ReportBanner } from "./Reports";
import { VenueNotice } from "./VenueNotice";

interface VenueCardProps {
  result: VenueResult;
  now: CentralNow;
  selected: boolean;
  dateActive: boolean;
  distanceMiles?: number | null;
  onSelect: (id: string) => void;
  onHover: (id: string | null) => void;
  actions: CommunityActions;
  specialEvents?: SpecialEvent[];
  onOpenSpecialEvent?: (event: SpecialEvent) => void;
}

export function DateChip({ result, now, dateActive }: { result: VenueResult; now: CentralNow; dateActive: boolean }) {
  const { venue, occurrence, status } = result;
  if (!occurrence) {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full bg-paper-2 px-2.5 py-1 text-xs font-semibold text-ink-2">
        <CalendarClock className="size-3.5" />
        {venue.schedule.scheduleSummary.split("·")[0].trim()}
      </span>
    );
  }
  const label = occurrenceLabel(venue, occurrence.date, now);
  const isToday = occurrence.date === nowForVenue(venue, now).date;
  if (status === "possible") {
    const days = venue.schedule.daysOfWeek.map((d) => WEEKDAY_SHORT[d]).join("/");
    const cadence = venue.schedule.frequency === "monthly" ? `Monthly ${days}` : `Select ${days}`;
    return (
      <span
        className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-mustard bg-mustard-soft/60 px-2.5 py-1 text-xs font-semibold text-[#7a5410]"
        data-testid="date-chip"
        title="This dance runs on select dates — check the organizer's calendar"
      >
        <CalendarClock className="size-3.5" />
        {dateActive
          ? `Maybe ${label.replace(/^(Tonight|Today|Tomorrow)/, (m) => m.toLowerCase())} · check calendar`
          : `${cadence} · check calendar`}
      </span>
    );
  }
  return (
    <span
      data-testid="date-chip"
      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-bold tracking-tight ${
        isToday ? "bg-mustard text-ink" : "bg-ink text-white"
      }`}
    >
      <CalendarClock className="size-3.5" />
      {label}
    </span>
  );
}

function VenueCardInner({ result, now, selected, dateActive, distanceMiles, onSelect, onHover, actions, specialEvents, onOpenSpecialEvent }: VenueCardProps) {
  const { venue, occurrence } = result;
  const report = headlineReport(venue);
  const holiday = occurrence ? holidayName(occurrence.date) : null;
  const lesson = venue.beginnerLesson ? lessonStartLabel(venue) : null;
  const clips = venue.youtubeVideos.length;

  return (
    <article
      data-testid="venue-card"
      data-venue-id={venue.id}
      aria-current={selected ? "true" : undefined}
      onMouseEnter={() => onHover(venue.id)}
      onMouseLeave={() => onHover(null)}
      onClick={() => onSelect(venue.id)}
      className={`group cursor-pointer rounded-2xl border bg-card p-3.5 shadow lg:p-4-[var(--shadow-card)] transition hover:border-ink-3/60 hover:shadow-md ${
        selected ? "border-ink ring-2 ring-mustard/60" : "border-line"
      }`}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        <DateChip result={result} now={now} dateActive={dateActive} />
        {venue.origin === "community" && <CommunityBadge />}
        {isCollegeClub(venue) && (
          <span className="inline-flex items-center gap-1 rounded-full bg-ocean-soft px-2 py-0.5 text-[11px] font-semibold text-ocean">
            <GraduationCap className="size-3" />
            College scene
          </span>
        )}
      </div>

      <h3 className="mt-2 font-display lg:mt-2.5 text-[19px] font-semibold leading-snug tracking-tight text-ink">
        <button
          type="button"
          className="text-left outline-none group-hover:underline group-hover:decoration-line-2 group-hover:underline-offset-4 focus-visible:underline"
          onClick={(event) => {
            event.stopPropagation();
            onSelect(venue.id);
          }}
        >
          {venue.name}
        </button>
      </h3>
      <VenueNotice venue={venue} now={now} className="my-2" />
      <p className="mt-0.5 flex items-center gap-1 text-[13px] text-ink-3">
        <MapPin className="size-3.5 shrink-0" />
        <span className="truncate">
          {venue.organizer} · {cityState(venue.city, venue.state)}
          {distanceMiles != null && (
            <span className="ml-1.5 shrink-0 rounded-full bg-ocean-soft px-1.5 py-0.5 text-[11px] font-semibold text-ocean" data-testid="distance">
              {distanceMiles < 10 ? distanceMiles.toFixed(1) : Math.round(distanceMiles)} mi
            </span>
          )}
        </span>
      </p>

      {venue.showDescriptionOnCard && venue.description && (
        <p className="mt-2 text-[13px] leading-relaxed text-ink-2" data-testid="card-description">
          {venue.description}
        </p>
      )}

      {/* Mobile: single-line metadata (music + size + top styles) */}
      <div className="mt-2 flex flex-wrap items-center gap-1.5 lg:hidden" data-testid="card-meta-mobile">
        <span className="shrink-0"><MusicBadge type={venue.musicType} /></span>
        <span className="shrink-0"><SizeBadge tier={venue.sizeTier} /></span>
        {venue.beginnerLesson && <span className="shrink-0"><BeginnerBadge time={lesson} /></span>}
        <div className="flex flex-wrap items-center gap-1">
          {venue.styles.slice(0, 2).map((style) => (
            <span key={style} className="shrink-0 rounded-md border border-line px-1.5 py-0.5 text-[11px] font-medium text-ink-2">
              {style}
            </span>
          ))}
          {venue.styles.length > 2 && <span className="shrink-0 text-[11px] font-medium text-ink-3">+{venue.styles.length - 2}</span>}
        </div>
      </div>

      <div className="mt-3 hidden flex-wrap items-center gap-1.5 lg:flex">
        <MusicBadge type={venue.musicType} />
        <SizeBadge tier={venue.sizeTier} />
        {venue.beginnerLesson && <BeginnerBadge time={lesson} />}
        {clips > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-paper-2 px-2 py-0.5 text-xs font-medium text-ink-2">
            <CirclePlay className="size-3.5 text-ember" />
            {clips} clip{clips === 1 ? "" : "s"}
          </span>
        )}
      </div>

      <div className="mt-2.5 hidden lg:block">
        <StyleTags styles={venue.styles} />
      </div>

      {specialEvents && specialEvents.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5" data-testid="card-special-events">
          {specialEvents.map((ev) => (
            <button
              key={ev.id}
              type="button"
              title={`${ev.title} (${ev.date})`}
              onClick={(e) => {
                e.stopPropagation();
                onOpenSpecialEvent?.(ev);
              }}
              className="inline-flex max-w-full items-center gap-1 rounded-full border border-mustard/70 bg-mustard-soft px-2.5 py-0.5 text-[11px] font-bold text-[#7A4F01] transition hover:border-[#C4820E] hover:bg-[#f7e3b2]"
            >
              <Star className="size-3 shrink-0 fill-[#C4820E] text-[#C4820E]" />
              <span className="truncate">Special Event · {eventBadgeLabel(ev)}</span>
            </button>
          ))}
        </div>
      )}

      {venue.bands && venue.bands.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5" data-testid="card-bands">
          {venue.bands.map((band) => (
            <span
              key={band.id}
              title={band.name + " — " + band.scheduleText}
              className="inline-flex max-w-full items-center gap-1 rounded-full bg-plum-soft px-2 py-0.5 text-[11px] font-semibold text-plum"
            >
              <Music className="size-3 shrink-0" />
              <span className="truncate">{band.name}</span>
            </span>
          ))}
        </div>
      )}

      {(venue.coverCharge || holiday || isSemesterBased(venue)) && (
        <div className="mt-2.5 space-y-1 text-xs text-ink-2">
          {venue.coverCharge && (
            <p className="flex items-start gap-1.5">
              <Ticket className="mt-[1px] size-3.5 shrink-0 text-ink-3" />
              <span className="line-clamp-1">{venue.coverCharge}</span>
            </p>
          )}
          {holiday && (
            <p className="font-medium text-ember">{holiday} — confirm with the organizer before heading out.</p>
          )}
          {isSemesterBased(venue) && <p className="text-ink-3">Runs during academic semesters.</p>}
        </div>
      )}

      {report && (
        <div className="mt-3">
          <ReportBanner report={report} compact />
        </div>
      )}

      <div
        className="mt-3.5 hidden flex-wrap items-center gap-1.5 border-t border-dashed border-line pt-3 lg:flex"
        onClick={(event) => event.stopPropagation()}
      >
        <ConfirmButton venue={venue} onConfirm={actions.confirm} />
        <TagChip venue={venue} kind="crowd" onVote={actions.vote} />
        <TagChip venue={venue} kind="floor" onVote={actions.vote} />
      </div>
    </article>
  );
}

export const VenueCard = memo(VenueCardInner);
