import {
  ArrowLeft,
  CalendarDays,
  Car,
  CircleCheck,
  Clock,
  ExternalLink,
  Flag,
  Globe,
  MapPin,
  Music,
  Navigation,
  Ruler,
  ShieldCheck,
  Ticket,
  Users,
  X,
} from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  holidayName,
  isIrregular,
  isSemesterBased,
  occurrenceLabel,
  upcomingOccurrences,
  nowForVenue,
  type CentralNow,
} from "../../shared/schedule";
import type { TagKind, Venue } from "../../shared/types";
import {
  directionsUrl,
  isCollegeClub,
  sizeLabel,
  sourcePlatformLabel,
  venueTypeLabel,
} from "../../shared/venue-utils";
import type { VenueResult } from "../lib/filters";
import { cityState } from "../lib/regions";
import { formatVerified, hostname, timeAgo, topVote } from "../lib/format";
import { CROWD_OPTIONS, FLOOR_OPTIONS } from "../../shared/constants";
import { BeginnerBadge, CollegeBadge, CommunityBadge, MusicBadge, SizeBadge, StyleTags } from "./Badges";
import { confirmationLine, ConfirmButton, TagVoter, type CommunityActions } from "./Community";
import { DateChip } from "./VenueCard";
import { ReportBanner } from "./Reports";
import { VenueNotice } from "./VenueNotice";
import { YouTubeClip } from "./YouTubeClip";

export type MissingField = "coverCharge" | "parkingNotes" | "calendarUrl" | "website" | "ageLimit" | "lessonTime";

interface VenueDetailProps {
  result: VenueResult;
  now: CentralNow;
  dateActive: boolean;
  onClose: () => void;
  actions: CommunityActions;
  onReport: (venue: Venue, field?: MissingField) => void;
}

function Section({ title, children, testId }: { title: string; children: ReactNode; testId?: string }) {
  return (
    <section className="border-t border-line px-5 py-5 lg:px-6" data-testid={testId}>
      <h3 className="eyebrow mb-3">{title}</h3>
      {children}
    </section>
  );
}

function Row({ icon, label, children }: { icon: ReactNode; label: string; children: ReactNode }) {
  return (
    <div className="flex gap-3 py-2">
      <span className="mt-0.5 text-ink-3">{icon}</span>
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium text-ink-3">{label}</div>
        <div className="mt-0.5 text-sm text-ink">{children}</div>
      </div>
    </div>
  );
}

function Unconfirmed({ onAdd, testId }: { onAdd: () => void; testId?: string }) {
  return (
    <button
      type="button"
      onClick={onAdd}
      data-testid={testId}
      className="inline-flex items-center gap-1.5 rounded-lg border border-dashed border-line-2 px-2.5 py-1 text-[13px] font-medium text-ink-3 transition hover:border-ink hover:text-ink"
    >
      Unconfirmed — tap to add
    </button>
  );
}

function FieldNote({ venue, field }: { venue: Venue; field: MissingField }) {
  const note = venue.community.reports.find((r) => r.kind === "missing_info" && r.field === field);
  if (!note) return null;
  return (
    <p className="mt-1 rounded-lg bg-sage-soft px-2.5 py-1.5 text-xs text-sage">
      <span className="font-semibold">Community says:</span> {note.details}{" "}
      <span className="opacity-75">· {timeAgo(note.createdAt)} · unverified</span>
    </p>
  );
}

function TagField({
  venue,
  kind,
  official,
  actions,
}: {
  venue: Venue;
  kind: TagKind;
  official: string | null;
  actions: CommunityActions;
}) {
  const [open, setOpen] = useState(false);
  const votes = kind === "crowd" ? venue.community.crowdVotes : venue.community.floorVotes;
  const top = topVote(votes, kind === "crowd" ? CROWD_OPTIONS : FLOOR_OPTIONS);
  return (
    <div data-testid={`field-${kind}`}>
      <div className="flex flex-wrap items-center gap-2">
        {official ? (
          <span className="font-medium">{official}</span>
        ) : top ? null : (
          <Unconfirmed onAdd={() => setOpen(true)} testId={`unconfirmed-${kind}`} />
        )}
        {top && (
          <span className="inline-flex items-center gap-1 rounded-full bg-sage-soft px-2 py-0.5 text-xs font-semibold text-sage">
            <Users className="size-3" />
            Community: {top.value}
            {kind === "crowd" ? " dancers" : ""} ({top.count})
          </span>
        )}
        {(official || top) && !open && (
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="text-xs font-semibold text-ink-3 underline-offset-4 hover:text-ink hover:underline"
          >
            {official && !top ? "Add your take" : "Vote"}
          </button>
        )}
      </div>
      {open && (
        <div className="mt-2 rounded-xl bg-paper-2/70 p-2.5 animate-pop-in">
          <TagVoter venue={venue} kind={kind} onVote={actions.vote} layout="chips" />
          <button
            type="button"
            onClick={() => setOpen(false)}
            className="mt-2 text-xs font-semibold text-ink-3 hover:text-ink"
          >
            Done
          </button>
        </div>
      )}
    </div>
  );
}

export function VenueDetail({ result, now, dateActive, onClose, actions, onReport }: VenueDetailProps) {
  const { venue } = result;
  const scrollRef = useRef<HTMLDivElement>(null);
  const upcoming = upcomingOccurrences(venue, now, 4);
  const irregular = isIrregular(venue);
  const confirmLine = confirmationLine(venue);

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 });
  }, [venue.id]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !document.querySelector('[role="dialog"][aria-modal="true"]')) onClose();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  return (
    <aside
      className="fixed inset-0 z-[1200] flex flex-col bg-paper animate-sheet-up md:absolute md:z-20 md:animate-slide-in"
      data-testid="venue-detail"
      aria-label={`${venue.name} details`}
    >
      <div className="flex shrink-0 items-center gap-2 border-b border-line bg-paper/95 px-3 py-2.5 backdrop-blur pt-[max(0.625rem,env(safe-area-inset-top))]">
        <button
          type="button"
          onClick={onClose}
          data-testid="close-detail"
          className="inline-flex items-center gap-1.5 rounded-full border border-line-2 bg-paper-2/70 px-3 py-1.5 text-sm font-semibold text-ink shadow-sm transition hover:border-ink hover:bg-paper-2"
        >
          <ArrowLeft className="size-4" />
          <span className="hidden md:inline">All dances</span>
          <span className="md:hidden">Back</span>
        </button>
        <div className="flex-1" />
        <button
          type="button"
          onClick={() => onReport(venue)}
          data-testid="open-report"
          className="inline-flex items-center gap-1.5 rounded-full border border-line-2 px-3 py-1.5 text-xs font-semibold text-ink-2 hover:border-ink hover:text-ink"
        >
          <Flag className="size-3.5" />
          Report schedule change
        </button>
        <button
          type="button"
          onClick={onClose}
          className="grid size-8 place-items-center rounded-full text-ink-3 hover:bg-paper-2 hover:text-ink md:hidden"
          aria-label="Close"
        >
          <X className="size-4" />
        </button>
      </div>

      <div ref={scrollRef} className="scroll-thin min-h-0 flex-1 overflow-y-auto pb-10">
        <div className="px-5 pb-5 pt-5 lg:px-6">
          <div className="flex flex-wrap items-center gap-1.5">
            <DateChip result={result} now={now} dateActive={dateActive} />
            {venue.origin === "community" && <CommunityBadge />}
            {isCollegeClub(venue) && <CollegeBadge />}
          </div>
          <h2 className="mt-3 font-display text-[28px] font-semibold leading-[1.15] tracking-tight" data-testid="detail-name">
            {venue.name}
          </h2>
          <p className="mt-1.5 text-sm text-ink-2">
            <span className="font-semibold text-ink">{venue.organizer}</span> · {cityState(venue.city, venue.state)}
            {venue.metro !== venue.city ? ` · ${venue.metro}` : ""}
          </p>
          <VenueNotice venue={venue} now={now} className="mt-3" />
          {venue.description && <p className="mt-3 text-[15px] leading-relaxed text-ink-2">{venue.description}</p>}

          <div className="mt-4 flex flex-wrap gap-2">
            <a
              href={directionsUrl(venue)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 rounded-full bg-ink px-4 py-2 text-sm font-semibold text-white hover:bg-ink-2"
            >
              <Navigation className="size-4" />
              Directions
            </a>
            {venue.website && (
              <a
                href={venue.website}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-line-2 bg-card px-4 py-2 text-sm font-semibold hover:border-ink"
              >
                <Globe className="size-4" />
                Website
              </a>
            )}
            {venue.calendarUrl && (
              <a
                href={venue.calendarUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1.5 rounded-full border border-line-2 bg-card px-4 py-2 text-sm font-semibold hover:border-ink"
              >
                <CalendarDays className="size-4" />
                Calendar
              </a>
            )}
          </div>

          {venue.community.reports.filter((r) => r.kind !== "missing_info").length > 0 && (
            <div className="mt-4 space-y-2" data-testid="detail-reports">
              {venue.community.reports
                .filter((r) => r.kind !== "missing_info")
                .slice(0, 3)
                .map((report) => (
                  <ReportBanner key={report.id} report={report} />
                ))}
            </div>
          )}
        </div>

        <Section title="Schedule & upcoming dates" testId="detail-schedule">
          <p className="text-[15px] font-medium leading-snug">{venue.schedule.scheduleSummary}</p>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <div className="rounded-xl bg-card p-3 ring-1 ring-line">
              <div className="text-xs font-medium text-ink-3">Lesson</div>
              <div className="mt-0.5 text-sm font-semibold">{venue.schedule.lessonTime ?? "No lesson listed"}</div>
            </div>
            <div className="rounded-xl bg-card p-3 ring-1 ring-line">
              <div className="text-xs font-medium text-ink-3">Social dancing</div>
              <div className="mt-0.5 text-sm font-semibold">{venue.schedule.socialTime ?? "See calendar"}</div>
            </div>
          </div>
          <div className="mt-4">
            <div className="mb-1.5 text-xs font-semibold text-ink-2">
              {irregular ? "Possible upcoming dates — confirm on their calendar" : "Next dates"}
            </div>
            <ul className="divide-y divide-line overflow-hidden rounded-xl ring-1 ring-line" data-testid="upcoming-dates">
              {upcoming.map((occ) => {
                const holiday = holidayName(occ.date);
                return (
                  <li key={occ.date} className="flex items-center gap-3 bg-card px-3 py-2.5 text-sm">
                    <Clock className="size-4 shrink-0 text-ink-3" />
                    <span className="flex-1 font-medium">{occurrenceLabel(venue, occ.date, now)}</span>
                    {occ.date === nowForVenue(venue, now).date && (
                      <span className="rounded-full bg-mustard px-2 py-0.5 text-[11px] font-bold">Today</span>
                    )}
                    {holiday && (
                      <span className="rounded-full bg-ember-soft px-2 py-0.5 text-[11px] font-semibold text-ember">
                        {holiday}
                      </span>
                    )}
                    {occ.certainty === "possible" && (
                      <span className="rounded-full border border-dashed border-mustard px-2 py-0.5 text-[11px] font-semibold text-[#7a5410]">
                        Verify
                      </span>
                    )}
                  </li>
                );
              })}
            </ul>
            {isSemesterBased(venue) && (
              <p className="mt-2 text-xs text-ink-3">
                Campus clubs meet during fall and spring semesters — expect breaks over holidays and summer.
              </p>
            )}
          </div>
        </Section>

        <Section title={venue.musicType === null && !venue.musicNotes ? "Styles" : "Music & styles"} testId="detail-music">
          <div className="flex flex-wrap items-center gap-1.5">
            <MusicBadge type={venue.musicType} />
            {venue.beginnerLesson && <BeginnerBadge />}
          </div>
          {venue.musicNotes && <p className="mt-2.5 text-sm leading-relaxed text-ink-2">{venue.musicNotes}</p>}
          <div className="mt-3">
            <StyleTags styles={venue.styles} max={10} />
          </div>
          <Row icon={<CircleCheck className="size-4" />} label="Beginner lesson">
            {venue.beginnerLesson ? (venue.lessonNotes ?? "Yes — included") : "No beginner lesson listed"}
          </Row>
          <Row icon={<Ticket className="size-4" />} label="Cover charge">
            {venue.coverCharge ?? <Unconfirmed onAdd={() => onReport(venue, "coverCharge")} testId="unconfirmed-cover" />}
            <FieldNote venue={venue} field="coverCharge" />
          </Row>
        </Section>

        {venue.bands && venue.bands.length > 0 && (
          <Section title="Featured Swing Bands" testId="detail-bands">
            <ul className="space-y-2">
              {venue.bands.map((band) => (
                <li key={band.id} className="rounded-xl border border-line bg-card px-3.5 py-2.5" data-testid="detail-band">
                  <p className="flex items-center gap-1.5 text-sm font-semibold text-ink">
                    <Music className="size-4 text-plum" />
                    {band.name}
                  </p>
                  <p className="mt-0.5 pl-[22px] text-[13px] text-ink-2">{band.scheduleText}</p>
                  <p className="mt-0.5 pl-[22px] text-xs text-ink-3">{band.subgenre}</p>
                </li>
              ))}
            </ul>
          </Section>
        )}

        <Section title="Vibe & space" testId="detail-vibe">
          <Row icon={<Users className="size-4" />} label="Crowd size">
            <TagField venue={venue} kind="crowd" official={venue.crowdSizeLabel} actions={actions} />
          </Row>
          <Row icon={<Ruler className="size-4" />} label="Floor type">
            <TagField venue={venue} kind="floor" official={venue.floorType} actions={actions} />
          </Row>
          <Row icon={<MapPin className="size-4" />} label="Venue">
            <div className="flex flex-wrap items-center gap-1.5">
              <span>{venueTypeLabel(venue.venueType)}</span>
              <SizeBadge tier={venue.sizeTier} />
            </div>
            <a
              href={directionsUrl(venue)}
              target="_blank"
              rel="noreferrer"
              className="mt-1 inline-flex items-center gap-1 text-ink-2 underline decoration-line-2 underline-offset-4 hover:text-ink"
            >
              {venue.address}
              <ExternalLink className="size-3" />
            </a>
            {venue.locationApproximate && (
              <p className="mt-1 text-xs text-ink-3">Pin placed at the city center — exact location not provided.</p>
            )}
          </Row>
          <Row icon={<ShieldCheck className="size-4" />} label="Age limit">
            {venue.ageLimit ?? <Unconfirmed onAdd={() => onReport(venue, "ageLimit")} />}
            <FieldNote venue={venue} field="ageLimit" />
          </Row>
          <Row icon={<Car className="size-4" />} label="Parking & transit">
            {venue.parkingNotes ?? <Unconfirmed onAdd={() => onReport(venue, "parkingNotes")} testId="unconfirmed-parking" />}
            <FieldNote venue={venue} field="parkingNotes" />
          </Row>
          <Row icon={<Globe className="size-4" />} label="Links">
            <div className="flex flex-col gap-1">
              {venue.website ? (
                <a href={venue.website} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-ink underline decoration-line-2 underline-offset-4">
                  {hostname(venue.website)} <ExternalLink className="size-3" />
                </a>
              ) : (
                <Unconfirmed onAdd={() => onReport(venue, "website")} />
              )}
              {venue.calendarUrl ? (
                venue.calendarUrl !== venue.website && (
                  <a href={venue.calendarUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-ink-2 underline decoration-line-2 underline-offset-4">
                    Calendar · {hostname(venue.calendarUrl)} <ExternalLink className="size-3" />
                  </a>
                )
              ) : (
                <span className="flex flex-wrap items-center gap-2 text-xs text-ink-3">
                  Calendar link: <Unconfirmed onAdd={() => onReport(venue, "calendarUrl")} />
                </span>
              )}
              <FieldNote venue={venue} field="calendarUrl" />
            </div>
          </Row>
          <Row icon={<CircleCheck className="size-4" />} label="Last verified">
            {formatVerified(venue.lastVerified)} · {sourcePlatformLabel(venue.sourcePlatform)}
            {venue.origin === "community" && venue.submittedBy && (
              <span className="text-ink-3"> · submitted by {venue.submittedBy}</span>
            )}
          </Row>
        </Section>

        <Section title={`Social-dancing clips${venue.youtubeVideos.length ? ` (${venue.youtubeVideos.length})` : ""}`} testId="detail-clips">
          {venue.youtubeVideos.length ? (
            <div className="grid gap-3">
              {venue.youtubeVideos.map((video) => (
                <YouTubeClip key={video.videoId} video={video} />
              ))}
            </div>
          ) : (
            <p className="text-sm text-ink-3">No clips yet for this night.</p>
          )}
          <p className="mt-2 text-xs text-ink-3">Preview the floor, the crowd and the vibe before you go.</p>
        </Section>

        <Section title="Community" testId="detail-community">
          <div className="rounded-2xl bg-card p-4 ring-1 ring-line">
            <p className="text-sm font-semibold">Danced here recently?</p>
            <p className="mt-0.5 text-xs text-ink-2">
              {confirmLine ?? "No community confirmations yet — be the first."}
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              <ConfirmButton venue={venue} onConfirm={actions.confirm} size="lg" />
              <button
                type="button"
                onClick={() => onReport(venue)}
                className="inline-flex items-center gap-1.5 rounded-full border border-line-2 px-4 py-2 text-sm font-semibold text-ink-2 hover:border-ink hover:text-ink"
              >
                <Flag className="size-4" />
                Report a change
              </button>
            </div>
          </div>
          <div className="mt-4 text-xs text-ink-3">
            {sizeLabel(venue.sizeTier)} venue · community tags and reports are unverified and shown as submitted.
          </div>
        </Section>
      </div>
    </aside>
  );
}
