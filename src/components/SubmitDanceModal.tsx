import { Check, LoaderCircle } from "lucide-react";
import { useEffect, useMemo, useState, type FormEvent, type ReactNode } from "react";
import { findCity, findOklahomaCity, OKLAHOMA_CITIES, TEXAS_CITIES } from "../../shared/cities";
import { US_STATES } from "../../shared/states";
import { MUSIC_TYPES, ORDINALS, SIZE_TIERS, SUBMIT_STYLES, VENUE_TYPES, WEEKDAY_SHORT } from "../../shared/constants";
import { buildScheduleSummary, formatHHMM } from "../../shared/schedule";
import type { Frequency, MusicType, SizeTier, SubmitDanceInput, Venue } from "../../shared/types";
import { parseYouTubeId, youTubeThumbnail } from "../../shared/youtube";
import { ApiError } from "../lib/api";
import { MusicDot } from "./Badges";
import { Modal } from "./Modal";

interface Draft {
  name: string;
  organizer: string;
  description: string;
  isCollegeClub: boolean;
  venueType: string;
  city: string;
  state: string;
  metro: string;
  address: string;
  sizeTier: SizeTier;
  frequency: Frequency;
  daysOfWeek: number[];
  weekOfMonth: number[];
  lessonStart: string;
  lessonEnd: string;
  socialStart: string;
  socialEnd: string;
  styles: string[];
  musicType: MusicType;
  musicNotes: string;
  beginnerLesson: boolean;
  lessonNotes: string;
  coverCharge: string;
  website: string;
  youtubeUrl: string;
  submittedBy: string;
}

const EMPTY: Draft = {
  name: "",
  organizer: "",
  description: "",
  isCollegeClub: false,
  venueType: "studio",
  city: "",
  state: "TX",
  metro: "",
  address: "",
  sizeTier: "medium",
  frequency: "weekly",
  daysOfWeek: [],
  weekOfMonth: [],
  lessonStart: "",
  lessonEnd: "",
  socialStart: "20:00",
  socialEnd: "23:00",
  styles: [],
  musicType: "dj",
  musicNotes: "",
  beginnerLesson: true,
  lessonNotes: "",
  coverCharge: "",
  website: "",
  youtubeUrl: "",
  submittedBy: "",
};

function timeRange(start: string, end: string): string | null {
  const s = start ? formatHHMM(start) : null;
  if (!s) return null;
  const e = end ? formatHHMM(end) : null;
  return e ? `${s} – ${e}` : s;
}

function validate(d: Draft): Record<string, string> {
  const errors: Record<string, string> = {};
  if (d.name.trim().length < 3) errors.name = "Add the dance or venue name";
  if (d.organizer.trim().length < 2) errors.organizer = "Who runs it?";
  if (d.city.trim().length < 2) errors.city = "Which city?";
  if (d.address.trim().length < 5) errors.address = "Add a street address";
  if (!d.state) errors.state = "Pick a state";
  if (d.daysOfWeek.length === 0) errors.daysOfWeek = "Pick at least one day";
  if (!d.socialStart) errors.socialStart = "When does social dancing start?";
  if (d.lessonEnd && !d.lessonStart) errors.lessonStart = "Add a lesson start time";
  if (d.styles.length === 0) errors.styles = "Pick at least one style";
  if (d.website.trim() && !/^(https?:\/\/)?[^\s/]+\.[^\s]+$/i.test(d.website.trim())) errors.website = "Enter a valid website URL";
  if (d.youtubeUrl.trim() && !parseYouTubeId(d.youtubeUrl)) errors.youtubeUrl = "That doesn't look like a YouTube video link";
  return errors;
}

function Field({
  label,
  optional,
  error,
  hint,
  children,
  className = "",
}: {
  label: string;
  optional?: boolean;
  error?: string;
  hint?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <label className={`block ${className}`}>
      <span className="mb-1.5 block text-sm font-semibold">
        {label} {optional && <span className="font-normal text-ink-3">(optional)</span>}
      </span>
      {children}
      {error ? (
        <span className="mt-1 block text-xs font-medium text-alert" role="alert">
          {error}
        </span>
      ) : hint ? (
        <span className="mt-1 block text-xs text-ink-3">{hint}</span>
      ) : null}
    </label>
  );
}

function ToggleChip({ on, onClick, children, testId }: { on: boolean; onClick: () => void; children: ReactNode; testId?: string }) {
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={onClick}
      data-testid={testId}
      className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold transition ${
        on ? "border-ink bg-ink text-white" : "border-line-2 bg-card text-ink-2 hover:border-ink-3 hover:text-ink"
      }`}
    >
      {on && <Check className="size-3.5" strokeWidth={3} />}
      {children}
    </button>
  );
}

function Step({ n, title, children }: { n: number; title: string; children: ReactNode }) {
  return (
    <section className="space-y-4">
      <h3 className="flex items-center gap-2.5 font-display text-lg font-semibold">
        <span className="grid size-6 place-items-center rounded-full bg-ink font-sans text-xs font-bold text-white">{n}</span>
        {title}
      </h3>
      {children}
    </section>
  );
}

interface SubmitDanceModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (input: SubmitDanceInput) => Promise<Venue>;
}

export function SubmitDanceModal({ open, onClose, onSubmit }: SubmitDanceModalProps) {
  const [draft, setDraft] = useState<Draft>(EMPTY);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (open) {
      setDraft(EMPTY);
      setErrors({});
    }
  }, [open]);

  const set = <K extends keyof Draft>(key: K, value: Draft[K]) => {
    setDraft((d) => ({ ...d, [key]: value }));
    setErrors((e) => {
      if (!e[key as string]) return e;
      const next = { ...e };
      delete next[key as string];
      return next;
    });
  };
  const toggleIn = <T,>(list: T[], value: T) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  const knownCity =
    draft.state === "TX"
      ? findCity(draft.city)
      : draft.state === "OK"
        ? findOklahomaCity(draft.city)
        : null;
  const videoId = parseYouTubeId(draft.youtubeUrl);
  const summary = useMemo(() => {
    if (draft.daysOfWeek.length === 0) return null;
    return buildScheduleSummary({
      frequency: draft.frequency,
      daysOfWeek: draft.daysOfWeek,
      weekOfMonth: draft.frequency === "monthly" ? draft.weekOfMonth : undefined,
      lessonTime: timeRange(draft.lessonStart, draft.lessonEnd),
      socialTime: timeRange(draft.socialStart, draft.socialEnd),
    });
  }, [draft]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    const found = validate(draft);
    setErrors(found);
    if (Object.keys(found).length) {
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-testid="submit-modal"] [aria-invalid="true"]')?.focus());
      return;
    }
    const input: SubmitDanceInput = {
      name: draft.name.trim(),
      organizer: draft.organizer.trim(),
      city: draft.city.trim(),
      state: draft.state || "TX",
      metro: draft.metro.trim() || null,
      address: draft.address.trim(),
      lat: null,
      lng: null,
      venueType: draft.venueType,
      sizeTier: draft.sizeTier,
      frequency: draft.frequency,
      daysOfWeek: draft.daysOfWeek,
      weekOfMonth: draft.frequency === "monthly" ? draft.weekOfMonth : undefined,
      lessonStart: draft.lessonStart || null,
      lessonEnd: draft.lessonEnd || null,
      socialStart: draft.socialStart,
      socialEnd: draft.socialEnd || null,
      styles: draft.styles,
      musicType: draft.musicType,
      musicNotes: draft.musicNotes.trim() || null,
      beginnerLesson: draft.beginnerLesson,
      lessonNotes: draft.lessonNotes.trim() || null,
      coverCharge: draft.coverCharge.trim() || null,
      website: draft.website.trim() || null,
      youtubeUrl: draft.youtubeUrl.trim() || null,
      description: draft.description.trim() || null,
      isCollegeClub: draft.isCollegeClub,
      submittedBy: draft.submittedBy.trim() || null,
    };
    setPending(true);
    try {
      await onSubmit(input);
      onClose();
    } catch (error) {
      if (error instanceof ApiError) setErrors({ form: error.message, ...error.fields });
      else setErrors({ form: "Something went wrong — please try again." });
    } finally {
      setPending(false);
    }
  };

  const errorCount = Object.keys(errors).filter((k) => k !== "form").length;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Submit a Dance"
      subtitle="Add a recurring swing night. Submissions are reviewed before they appear on the map with a Community Submitted badge."
      testId="submit-modal"
      footer={
        <div className="flex flex-wrap items-center justify-between gap-3">
          <p className="text-xs text-ink-3">
            {errors.form ? (
              <span className="font-medium text-alert">{errors.form}</span>
            ) : errorCount ? (
              <span className="font-medium text-alert">
                {errorCount} field{errorCount === 1 ? "" : "s"} need{errorCount === 1 ? "s" : ""} attention
              </span>
            ) : (
              "Only share details that are public. You can report changes later."
            )}
          </p>
          <button
            type="submit"
            form="submit-dance-form"
            disabled={pending}
            data-testid="submit-dance"
            className="inline-flex items-center gap-2 rounded-full bg-ember px-5 py-2.5 text-sm font-semibold text-white shadow-sm hover:bg-ember-dark disabled:opacity-60"
          >
            {pending && <LoaderCircle className="size-4 animate-spin" />}
            Submit for review
          </button>
        </div>
      }
    >
      <form id="submit-dance-form" onSubmit={submit} noValidate className="space-y-8">
        <Step n={1} title="The dance">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Dance or venue name" error={errors.name} className="sm:col-span-2">
              <input
                className="field"
                name="name"
                value={draft.name}
                onChange={(e) => set("name", e.target.value)}
                placeholder="e.g. Friday Night Swing at the Grange"
                maxLength={120}
                aria-invalid={Boolean(errors.name)}
              />
            </Field>
            <Field label="Organizer" error={errors.organizer}>
              <input
                className="field"
                name="organizer"
                value={draft.organizer}
                onChange={(e) => set("organizer", e.target.value)}
                placeholder="Group, studio or venue"
                maxLength={120}
                aria-invalid={Boolean(errors.organizer)}
              />
            </Field>
            <Field label="Venue type">
              <select className="field" name="venueType" value={draft.venueType} onChange={(e) => set("venueType", e.target.value)}>
                {VENUE_TYPES.map((t) => (
                  <option key={t.value} value={t.value}>
                    {t.label}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Short description" optional className="sm:col-span-2">
              <textarea
                className="field min-h-[72px] resize-y"
                name="description"
                value={draft.description}
                onChange={(e) => set("description", e.target.value)}
                placeholder="What makes this night special?"
                maxLength={500}
              />
            </Field>
            <label className="flex items-center gap-2.5 text-sm sm:col-span-2">
              <input
                type="checkbox"
                checked={draft.isCollegeClub}
                onChange={(e) => set("isCollegeClub", e.target.checked)}
                className="size-4 accent-[var(--color-ink)]"
              />
              Part of a college / university scene (student club or on-campus dance)
            </label>
          </div>
        </Step>

        <Step n={2} title="Where">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="State" error={errors.state}>
              <select
                className="field"
                name="state"
                data-testid="submit-state"
                value={draft.state}
                onChange={(e) => set("state", e.target.value)}
                autoComplete="address-level1"
                aria-invalid={Boolean(errors.state)}
              >
                {Object.entries(US_STATES)
                  .sort((a, b) => a[1].localeCompare(b[1]))
                  .map(([code, name]) => (
                    <option key={code} value={code}>
                      {name}
                    </option>
                  ))}
              </select>
            </Field>
            <Field
              label="City"
              error={errors.city}
              hint={
                  knownCity
                    ? `We'll place the pin from the street address, or at the center of ${knownCity.name}.`
                    : "We'll place the pin from the street address and city."
                }
            >
              <input
                className="field"
                name="city"
                list={draft.state === "TX" ? "tx-cities" : draft.state === "OK" ? "ok-cities" : undefined}
                value={draft.city}
                onChange={(e) => set("city", e.target.value)}
                placeholder="City"
                autoComplete="address-level2"
                aria-invalid={Boolean(errors.city)}
              />
              <datalist id="tx-cities">
                {TEXAS_CITIES.map((c) => (
                  <option key={c.name} value={c.name} />
                ))}
              </datalist>
              <datalist id="ok-cities">
                {OKLAHOMA_CITIES.map((c) => (
                  <option key={c.name} value={c.name} />
                ))}
              </datalist>
            </Field>
            <Field label="Street address" error={errors.address}>
              <input
                className="field"
                name="address"
                value={draft.address}
                onChange={(e) => set("address", e.target.value)}
                placeholder="123 Main St, City, ST 00000"
                autoComplete="street-address"
                maxLength={200}
                aria-invalid={Boolean(errors.address)}
              />
            </Field>
            <Field label="Metro / scene (optional)" hint="e.g. New York City, Bay Area, Chicago — defaults to the city.">
              <input
                className="field"
                name="metro"
                data-testid="submit-metro"
                value={draft.metro}
                onChange={(e) => set("metro", e.target.value)}
                placeholder="Metro area"
                maxLength={60}
              />
            </Field>
            <div className="sm:col-span-2">
              <span className="mb-1.5 block text-sm font-semibold">Venue size</span>
              <div className="flex flex-wrap gap-2">
                {SIZE_TIERS.map((s) => (
                  <ToggleChip key={s.value} on={draft.sizeTier === s.value} onClick={() => set("sizeTier", s.value)}>
                    {s.label} <span className="font-normal opacity-70">· {s.hint}</span>
                  </ToggleChip>
                ))}
              </div>
            </div>
          </div>
        </Step>

        <Step n={3} title="When">
          <div className="space-y-4">
            <div>
              <span className="mb-1.5 block text-sm font-semibold">How often?</span>
              <div className="inline-flex rounded-full bg-paper-2 p-1">
                {(
                  [
                    ["weekly", "Weekly"],
                    ["monthly", "Monthly"],
                    ["select_dates", "Select dates"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    key={value}
                    type="button"
                    onClick={() => set("frequency", value)}
                    aria-pressed={draft.frequency === value}
                    className={`rounded-full px-4 py-1.5 text-sm font-semibold transition ${
                      draft.frequency === value ? "bg-ink text-white" : "text-ink-2 hover:text-ink"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className="mb-1.5 block text-sm font-semibold">Day of the week</span>
              <div className="flex flex-wrap gap-1.5" data-testid="submit-days">
                {WEEKDAY_SHORT.map((label, day) => (
                  <ToggleChip key={label} on={draft.daysOfWeek.includes(day)} onClick={() => set("daysOfWeek", toggleIn(draft.daysOfWeek, day).sort())}>
                    {label}
                  </ToggleChip>
                ))}
              </div>
              {errors.daysOfWeek && <span className="mt-1 block text-xs font-medium text-alert">{errors.daysOfWeek}</span>}
            </div>
            {draft.frequency === "monthly" && (
              <div>
                <span className="mb-1.5 block text-sm font-semibold">
                  Which week(s) of the month? <span className="font-normal text-ink-3">(leave empty if it varies)</span>
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {[1, 2, 3, 4, 5].map((w) => (
                    <ToggleChip key={w} on={draft.weekOfMonth.includes(w)} onClick={() => set("weekOfMonth", toggleIn(draft.weekOfMonth, w).sort())}>
                      {ORDINALS[w]}
                    </ToggleChip>
                  ))}
                </div>
              </div>
            )}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Field label="Lesson start" optional error={errors.lessonStart}>
                <input type="time" className="field" name="lessonStart" value={draft.lessonStart} onChange={(e) => set("lessonStart", e.target.value)} />
              </Field>
              <Field label="Lesson end" optional>
                <input type="time" className="field" name="lessonEnd" value={draft.lessonEnd} onChange={(e) => set("lessonEnd", e.target.value)} />
              </Field>
              <Field label="Social starts" error={errors.socialStart}>
                <input
                  type="time"
                  className="field"
                  name="socialStart"
                  value={draft.socialStart}
                  onChange={(e) => set("socialStart", e.target.value)}
                  aria-invalid={Boolean(errors.socialStart)}
                />
              </Field>
              <Field label="Social ends" optional>
                <input type="time" className="field" name="socialEnd" value={draft.socialEnd} onChange={(e) => set("socialEnd", e.target.value)} />
              </Field>
            </div>
            {summary && (
              <p className="rounded-xl bg-mustard-soft px-3 py-2 text-sm text-[#6b4a0e]" data-testid="schedule-preview">
                <span className="font-semibold">Preview:</span> {summary}
              </p>
            )}
          </div>
        </Step>

        <Step n={4} title="Music & styles">
          <div className="space-y-4">
            <div>
              <span className="mb-1.5 block text-sm font-semibold">Dance styles</span>
              <div className="flex flex-wrap gap-1.5" data-testid="submit-styles">
                {SUBMIT_STYLES.map((style) => (
                  <ToggleChip key={style} on={draft.styles.includes(style)} onClick={() => set("styles", toggleIn(draft.styles, style))}>
                    {style}
                  </ToggleChip>
                ))}
              </div>
              {errors.styles && <span className="mt-1 block text-xs font-medium text-alert">{errors.styles}</span>}
            </div>
            <div>
              <span className="mb-1.5 block text-sm font-semibold">Music</span>
              <div className="flex flex-wrap gap-1.5" data-testid="submit-music">
                {MUSIC_TYPES.map((m) => (
                  <ToggleChip key={m.value} on={draft.musicType === m.value} onClick={() => set("musicType", m.value)}>
                    <MusicDot type={m.value} className="size-2.5" />
                    {m.label}
                  </ToggleChip>
                ))}
              </div>
            </div>
            <Field label="Band / DJ notes" optional>
              <input
                className="field"
                name="musicNotes"
                value={draft.musicNotes}
                onChange={(e) => set("musicNotes", e.target.value)}
                placeholder="e.g. Live band 1st Fridays, DJ otherwise"
                maxLength={300}
              />
            </Field>
            <div className="grid gap-4 sm:grid-cols-[auto_1fr] sm:items-start">
              <label className="flex items-center gap-2.5 pt-2 text-sm font-semibold">
                <input
                  type="checkbox"
                  checked={draft.beginnerLesson}
                  onChange={(e) => set("beginnerLesson", e.target.checked)}
                  className="size-4 accent-[var(--color-ink)]"
                  name="beginnerLesson"
                />
                Beginner lesson
              </label>
              {draft.beginnerLesson && (
                <input
                  className="field"
                  name="lessonNotes"
                  value={draft.lessonNotes}
                  onChange={(e) => set("lessonNotes", e.target.value)}
                  placeholder="Lesson details (optional) — e.g. drop-in, no partner needed"
                  maxLength={300}
                />
              )}
            </div>
          </div>
        </Step>

        <Step n={5} title="Details">
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Cover charge" optional>
              <input className="field" name="coverCharge" value={draft.coverCharge} onChange={(e) => set("coverCharge", e.target.value)} placeholder="$10 / $5 students" maxLength={80} />
            </Field>
            <Field label="Website" optional error={errors.website}>
              <input
                className="field"
                name="website"
                inputMode="url"
                value={draft.website}
                onChange={(e) => set("website", e.target.value)}
                placeholder="https://"
                aria-invalid={Boolean(errors.website)}
              />
            </Field>
            <Field label="YouTube clip of the social" optional error={errors.youtubeUrl} className="sm:col-span-2">
              <div className="flex items-center gap-3">
                <input
                  className="field"
                  name="youtubeUrl"
                  inputMode="url"
                  value={draft.youtubeUrl}
                  onChange={(e) => set("youtubeUrl", e.target.value)}
                  placeholder="https://youtube.com/watch?v=…"
                  aria-invalid={Boolean(errors.youtubeUrl)}
                />
                {videoId && (
                  <img src={youTubeThumbnail(videoId)} alt="Video preview" className="h-12 w-20 shrink-0 rounded-lg object-cover ring-1 ring-line" />
                )}
              </div>
            </Field>
            <Field label="Your name" optional>
              <input className="field" name="submittedBy" value={draft.submittedBy} onChange={(e) => set("submittedBy", e.target.value)} maxLength={80} placeholder="Shown as the submitter" />
            </Field>
          </div>
        </Step>
      </form>
    </Modal>
  );
}
