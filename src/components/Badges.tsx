import { BadgeCheck, GraduationCap, Sparkles } from "lucide-react";
import type { MusicType, SizeTier } from "../../shared/types";
import { musicLabel, sizeLabel } from "../../shared/venue-utils";

export function MusicDot({ type, className = "size-2.5" }: { type: MusicType; className?: string }) {
  const style =
    type === "both"
      ? { background: "linear-gradient(135deg, var(--color-ember) 0 50%, var(--color-ocean) 50% 100%)" }
      : { background: type === "live_band" ? "var(--color-ember)" : "var(--color-ocean)" };
  return <span aria-hidden className={`inline-block shrink-0 rounded-full ${className}`} style={style} />;
}

export function MusicBadge({ type }: { type: MusicType | null }) {
  if (type === null) return null;
  const tone =
    type === "live_band"
      ? "bg-ember-soft text-ember"
      : type === "dj"
        ? "bg-ocean-soft text-ocean"
        : "bg-plum-soft text-plum";
  return (
    <span className={`inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-xs font-semibold ${tone}`}>
      <MusicDot type={type} className="size-2" />
      {musicLabel(type)}
    </span>
  );
}

const SIZE_DOTS: Record<SizeTier, number> = { small: 1, medium: 2, large: 3 };

export function SizeBadge({ tier }: { tier: SizeTier }) {
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full bg-paper-2 px-2 py-0.5 text-xs font-medium text-ink-2"
      title={`${sizeLabel(tier)} venue`}
    >
      <span className="flex items-end gap-[2px]" aria-hidden>
        {[1, 2, 3].map((n) => (
          <span
            key={n}
            className={`inline-block w-[3px] rounded-sm ${n <= SIZE_DOTS[tier] ? "bg-ink-2" : "bg-line-2"}`}
            style={{ height: 3 + n * 2.5 }}
          />
        ))}
      </span>
      {sizeLabel(tier)}
    </span>
  );
}

export function StyleTags({ styles, max = 3 }: { styles: string[]; max?: number }) {
  const shown = styles.slice(0, max);
  const extra = styles.length - shown.length;
  return (
    <div className="flex flex-wrap gap-1">
      {shown.map((style) => (
        <span key={style} className="rounded-md border border-line px-1.5 py-0.5 text-[11px] font-medium text-ink-2">
          {style}
        </span>
      ))}
      {extra > 0 && (
        <span className="rounded-md px-1 py-0.5 text-[11px] font-medium text-ink-3" title={styles.slice(max).join(", ")}>
          +{extra}
        </span>
      )}
    </div>
  );
}

export function CommunityBadge({ compact = false }: { compact?: boolean }) {
  return (
    <span
      className="inline-flex items-center gap-1 rounded-full bg-sage-soft px-2 py-0.5 text-[11px] font-semibold text-sage"
      data-testid="community-badge"
    >
      <Sparkles className="size-3" />
      {compact ? "Community" : "Community Submitted"}
    </span>
  );
}

export function CollegeBadge() {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-ocean-soft px-2 py-0.5 text-[11px] font-semibold text-ocean">
      <GraduationCap className="size-3" />
      College scene
    </span>
  );
}

export function BeginnerBadge({ time }: { time?: string | null }) {
  return (
    <span className="inline-flex items-center gap-1 rounded-full bg-sage-soft px-2 py-0.5 text-xs font-semibold text-sage">
      <BadgeCheck className="size-3.5" />
      Beginner lesson{time ? ` ${time}` : ""}
    </span>
  );
}
