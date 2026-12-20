import { Check, ChevronDown, LoaderCircle, ShieldCheck, Users } from "lucide-react";
import { useRef, useState } from "react";
import { CROWD_OPTIONS, FLOOR_OPTIONS } from "../../shared/constants";
import type { TagKind, Venue } from "../../shared/types";
import { formatStamp, timeAgo, topVote, totalVotes } from "../lib/format";
import { Popover } from "./Popover";

export interface CommunityActions {
  confirm: (venue: Venue) => Promise<void>;
  vote: (venue: Venue, kind: TagKind, value: string) => Promise<void>;
}

const CONFIRM_WINDOW_MS = 20 * 60 * 60 * 1000;

export function confirmedRecently(venue: Venue): boolean {
  const mine = venue.community.mine.confirmedAt;
  return Boolean(mine && Date.now() - Date.parse(mine) < CONFIRM_WINDOW_MS);
}

export function ConfirmButton({
  venue,
  onConfirm,
  size = "sm",
}: {
  venue: Venue;
  onConfirm: CommunityActions["confirm"];
  size?: "sm" | "lg";
}) {
  const [pending, setPending] = useState(false);
  const done = confirmedRecently(venue);
  const { confirmCount, lastConfirmedAt } = venue.community;
  const title = lastConfirmedAt
    ? `${confirmCount} community confirmation${confirmCount === 1 ? "" : "s"} · last ${formatStamp(lastConfirmedAt)}`
    : "Be the first to confirm this dance is still running";

  return (
    <button
      type="button"
      title={title}
      data-testid="confirm-active"
      aria-pressed={done}
      disabled={pending}
      onClick={async (event) => {
        event.stopPropagation();
        if (done) return;
        setPending(true);
        try {
          await onConfirm(venue);
        } finally {
          setPending(false);
        }
      }}
      className={`inline-flex min-h-[34px] shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full border font-semibold transition ${
        size === "lg" ? "px-4 py-2 text-sm" : "px-2.5 py-1.5 text-xs"
      } ${
        done
          ? "border-sage/30 bg-sage-soft text-sage"
          : "border-line-2 bg-card text-ink-2 hover:border-sage hover:text-sage"
      }`}
    >
      {pending ? (
        <LoaderCircle className="size-3.5 animate-spin" />
      ) : done ? (
        <Check className="size-3.5" strokeWidth={3} />
      ) : (
        <ShieldCheck className="size-3.5" />
      )}
      {done ? "Confirmed" : "Confirm still active"}
      <span
        data-testid="confirm-count"
        className={`rounded-full px-1.5 text-[11px] tabular-nums ${done ? "bg-sage/15" : "bg-paper-2 text-ink-3"}`}
      >
        {confirmCount}
      </span>
    </button>
  );
}

export function confirmationLine(venue: Venue): string | null {
  const { confirmCount, lastConfirmedAt } = venue.community;
  if (!confirmCount || !lastConfirmedAt) return null;
  return `Confirmed active by ${confirmCount} dancer${confirmCount === 1 ? "" : "s"} · last ${timeAgo(lastConfirmedAt)}`;
}

const TAG_META: Record<TagKind, { label: string; options: readonly string[]; unit?: string }> = {
  crowd: { label: "Crowd size", options: CROWD_OPTIONS, unit: "dancers" },
  floor: { label: "Floor type", options: FLOOR_OPTIONS },
};

export function TagVoter({
  venue,
  kind,
  onVote,
  layout = "list",
}: {
  venue: Venue;
  kind: TagKind;
  onVote: CommunityActions["vote"];
  layout?: "list" | "chips";
}) {
  const meta = TAG_META[kind];
  const votes = kind === "crowd" ? venue.community.crowdVotes : venue.community.floorVotes;
  const mine = kind === "crowd" ? venue.community.mine.crowdVote : venue.community.mine.floorVote;
  const total = totalVotes(votes);
  const [pending, setPending] = useState<string | null>(null);

  const cast = async (value: string) => {
    setPending(value);
    try {
      await onVote(venue, kind, value);
    } finally {
      setPending(null);
    }
  };

  if (layout === "chips") {
    return (
      <div className="flex flex-wrap gap-1.5" role="group" aria-label={`Vote ${meta.label}`} data-testid={`vote-${kind}`}>
        {meta.options.map((value) => {
          const count = votes[value] ?? 0;
          const on = mine === value;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={on}
              disabled={pending !== null}
              onClick={() => cast(value)}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-semibold transition ${
                on ? "border-ink bg-ink text-white" : "border-line-2 bg-card text-ink-2 hover:border-ink hover:text-ink"
              }`}
            >
              {pending === value ? <LoaderCircle className="size-3 animate-spin" /> : on && <Check className="size-3" strokeWidth={3} />}
              {value}
              {count > 0 && <span className={`tabular-nums ${on ? "text-white/70" : "text-ink-3"}`}>{count}</span>}
            </button>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-1" role="group" aria-label={`Vote ${meta.label}`} data-testid={`vote-${kind}`}>
      {meta.options.map((value) => {
        const count = votes[value] ?? 0;
        const on = mine === value;
        const pct = total ? Math.round((count / total) * 100) : 0;
        return (
          <button
            key={value}
            type="button"
            aria-pressed={on}
            disabled={pending !== null}
            onClick={(event) => {
              event.stopPropagation();
              cast(value);
            }}
            className={`relative flex w-full items-center gap-2 overflow-hidden rounded-xl border px-3 py-2 text-left text-sm transition ${
              on ? "border-ink font-semibold" : "border-line hover:border-ink-3"
            }`}
          >
            <span
              className={`absolute inset-y-0 left-0 ${on ? "bg-mustard-soft" : "bg-paper-2"}`}
              style={{ width: `${pct}%` }}
              aria-hidden
            />
            <span className="relative flex-1">
              {value}
              {meta.unit && kind === "crowd" && <span className="font-normal text-ink-3"> {meta.unit}</span>}
            </span>
            <span className="relative text-xs tabular-nums text-ink-3">
              {pending === value ? <LoaderCircle className="size-3.5 animate-spin" /> : count > 0 ? count : ""}
            </span>
            {on && <Check className="relative size-3.5" strokeWidth={3} />}
          </button>
        );
      })}
      <p className="px-1 pt-1 text-[11px] text-ink-3">
        {total ? `${total} community vote${total === 1 ? "" : "s"}` : "No votes yet"} · tap again to undo
      </p>
    </div>
  );
}

/** Compact summary of the community's answer for a tag. */
export function tagSummary(venue: Venue, kind: TagKind): string | null {
  const votes = kind === "crowd" ? venue.community.crowdVotes : venue.community.floorVotes;
  const top = topVote(votes, TAG_META[kind].options);
  return top ? top.value : null;
}

export function TagChip({ venue, kind, onVote }: { venue: Venue; kind: TagKind; onVote: CommunityActions["vote"] }) {
  const ref = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);
  const meta = TAG_META[kind];
  const community = tagSummary(venue, kind);
  const official = kind === "crowd" ? venue.crowdSizeLabel : venue.floorType;
  const mine = kind === "crowd" ? venue.community.mine.crowdVote : venue.community.mine.floorVote;
  const label = community ?? official;

  return (
    <>
      <button
        ref={ref}
        type="button"
        data-testid={`tag-chip-${kind}`}
        onClick={(event) => {
          event.stopPropagation();
          setOpen((v) => !v);
        }}
        aria-haspopup="dialog"
        aria-expanded={open}
        title={`${meta.label}${label ? `: ${label}` : " — unconfirmed"}`}
        className={`inline-flex min-h-[34px] shrink-0 items-center gap-1 whitespace-nowrap rounded-full border px-2.5 py-1.5 text-xs font-medium transition ${
          mine ? "border-ink/40 bg-paper-2 text-ink" : "border-line-2 bg-card text-ink-2 hover:border-ink-3 hover:text-ink"
        }`}
      >
        {kind === "crowd" ? <Users className="size-3.5 shrink-0" /> : <FloorIcon />}
        <span className="whitespace-nowrap">{label ?? (kind === "crowd" ? "Crowd?" : "Floor?")}</span>
        <ChevronDown className="size-3 shrink-0 opacity-60" />
      </button>
      <Popover open={open} onClose={() => setOpen(false)} anchorRef={ref} label={meta.label} className="w-64">
        <div className="p-3" onClick={(event) => event.stopPropagation()}>
          <div className="eyebrow pb-1">{meta.label}</div>
          {official && (
            <p className="pb-2 text-xs text-ink-2">
              Listed: <span className="font-semibold">{official}</span>
            </p>
          )}
          <TagVoter venue={venue} kind={kind} onVote={onVote} />
        </div>
      </Popover>
    </>
  );
}

function FloorIcon() {
  return (
    <svg viewBox="0 0 16 16" className="size-3.5 shrink-0" aria-hidden fill="none" stroke="currentColor" strokeWidth="1.6">
      <path d="M2 11.5h12M2 8h12M5 8v3.5M9 4.5V8M12 8v3.5M2 4.5h12" strokeLinecap="round" />
    </svg>
  );
}
