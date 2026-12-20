import { LoaderCircle } from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { REPORT_KINDS } from "../../shared/constants";
import type { ReportInput, ReportKind, Venue } from "../../shared/types";
import { ApiError } from "../lib/api";
import { Modal } from "./Modal";
import type { MissingField } from "./VenueDetail";

const FIELD_LABELS: Record<MissingField | "other", string> = {
  coverCharge: "Cover charge",
  parkingNotes: "Parking & transit",
  calendarUrl: "Calendar link",
  website: "Website",
  ageLimit: "Age limit",
  lessonTime: "Lesson time",
  other: "Something else",
};

const DATED: ReportKind[] = ["night_change", "time_change", "moved", "cancelled", "paused"];

interface ReportModalProps {
  venue: Venue | null;
  field?: MissingField;
  onClose: () => void;
  onSubmit: (venue: Venue, input: ReportInput) => Promise<void>;
}

export function ReportModal({ venue, field, onClose, onSubmit }: ReportModalProps) {
  const [kind, setKind] = useState<ReportKind>("night_change");
  const [details, setDetails] = useState("");
  const [infoField, setInfoField] = useState<MissingField | "other">("coverCharge");
  const [effectiveDate, setEffectiveDate] = useState("");
  const [reporterName, setReporterName] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [pending, setPending] = useState(false);

  useEffect(() => {
    if (!venue) return;
    setKind(field ? "missing_info" : "night_change");
    setInfoField(field ?? "coverCharge");
    setDetails("");
    setEffectiveDate("");
    setErrors({});
  }, [venue, field]);

  if (!venue) return null;

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (details.trim().length < 3) {
      setErrors({ details: "Tell dancers what changed" });
      return;
    }
    setPending(true);
    setErrors({});
    try {
      await onSubmit(venue, {
        kind,
        details: details.trim(),
        field: kind === "missing_info" ? infoField : null,
        effectiveDate: DATED.includes(kind) && effectiveDate ? effectiveDate : null,
        reporterName: reporterName.trim() || null,
      });
      onClose();
    } catch (error) {
      setErrors(error instanceof ApiError ? { form: error.message, ...error.fields } : { form: "Something went wrong" });
    } finally {
      setPending(false);
    }
  };

  const placeholder =
    kind === "missing_info"
      ? `e.g. ${infoField === "parkingNotes" ? "Free lot behind the building after 7 PM" : infoField === "coverCharge" ? "$10 at the door, cash or card" : "Add what you know"}`
      : kind === "cancelled"
        ? "e.g. Organizer announced the last dance was Dec 12"
        : kind === "night_change"
          ? "e.g. Moving to Fridays starting in January"
          : "What should dancers know?";

  return (
    <Modal
      open
      onClose={onClose}
      title={kind === "missing_info" ? "Add missing info" : "Report a schedule change"}
      subtitle={<span className="font-medium">{venue.name}</span>}
      testId="report-modal"
      footer={
        <div className="flex items-center justify-between gap-3">
          <p className="text-xs text-ink-3">Shown on the venue right away, marked unverified.</p>
          <button
            type="submit"
            form="report-form"
            disabled={pending}
            data-testid="submit-report"
            className="inline-flex items-center gap-2 rounded-full bg-ink px-5 py-2.5 text-sm font-semibold text-white disabled:opacity-60"
          >
            {pending && <LoaderCircle className="size-4 animate-spin" />}
            Post update
          </button>
        </div>
      }
    >
      <form id="report-form" onSubmit={submit} className="space-y-5">
        <fieldset>
          <legend className="mb-2 text-sm font-semibold">What changed?</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {REPORT_KINDS.map((option) => (
              <label
                key={option.value}
                className={`flex cursor-pointer gap-2.5 rounded-xl border p-3 transition ${
                  kind === option.value ? "border-ink bg-card ring-2 ring-mustard/50" : "border-line bg-card/60 hover:border-ink-3"
                }`}
              >
                <input
                  type="radio"
                  name="kind"
                  value={option.value}
                  checked={kind === option.value}
                  onChange={() => setKind(option.value)}
                  className="mt-0.5 accent-[var(--color-ink)]"
                />
                <span>
                  <span className="block text-sm font-semibold">{option.label}</span>
                  <span className="block text-xs text-ink-3">{option.hint}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>

        {kind === "missing_info" && (
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold">Which detail?</span>
            <select className="field" value={infoField} onChange={(e) => setInfoField(e.target.value as MissingField)}>
              {Object.entries(FIELD_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="block">
          <span className="mb-1.5 block text-sm font-semibold">Details</span>
          <textarea
            className="field min-h-[96px] resize-y"
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            placeholder={placeholder}
            maxLength={600}
            aria-invalid={Boolean(errors.details)}
            data-testid="report-details"
          />
          {errors.details && <span className="mt-1 block text-xs font-medium text-alert">{errors.details}</span>}
        </label>

        <div className="grid gap-4 sm:grid-cols-2">
          {DATED.includes(kind) && (
            <label className="block">
              <span className="mb-1.5 block text-sm font-semibold">
                Starting <span className="font-normal text-ink-3">(optional)</span>
              </span>
              <input type="date" className="field" value={effectiveDate} onChange={(e) => setEffectiveDate(e.target.value)} />
            </label>
          )}
          <label className="block">
            <span className="mb-1.5 block text-sm font-semibold">
              Your name <span className="font-normal text-ink-3">(optional)</span>
            </span>
            <input
              className="field"
              value={reporterName}
              onChange={(e) => setReporterName(e.target.value)}
              maxLength={80}
              placeholder="So organizers can follow up"
            />
          </label>
        </div>
        {errors.form && <p className="rounded-lg bg-alert-soft px-3 py-2 text-sm text-alert">{errors.form}</p>}
      </form>
    </Modal>
  );
}
