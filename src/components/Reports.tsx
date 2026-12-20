import { CircleAlert, Info, TriangleAlert } from "lucide-react";
import type { CommunityReport, ReportKind, Venue } from "../../shared/types";
import { formatShortDate } from "../../shared/schedule";
import { timeAgo } from "../lib/format";

export const REPORT_SHORT: Record<ReportKind, string> = {
  night_change: "Night changed",
  time_change: "Times changed",
  moved: "Moved venues",
  cancelled: "Reported cancelled",
  paused: "On a break",
  missing_info: "Community-added info",
  other: "Community note",
};

const SCHEDULE_KINDS: ReportKind[] = ["cancelled", "paused", "night_change", "time_change", "moved", "other"];

/** The most recent report that affects whether/when people should show up. */
export function headlineReport(venue: Venue): CommunityReport | null {
  return venue.community.reports.find((r) => SCHEDULE_KINDS.includes(r.kind)) ?? null;
}

export function ReportBanner({ report, compact = false }: { report: CommunityReport; compact?: boolean }) {
  const tone =
    report.kind === "cancelled"
      ? "border-alert/25 bg-alert-soft text-alert"
      : report.kind === "missing_info" || report.kind === "other"
        ? "border-line bg-paper-2 text-ink-2"
        : "border-mustard/40 bg-mustard-soft text-[#7a5410]";
  const Icon = report.kind === "cancelled" ? CircleAlert : report.kind === "other" || report.kind === "missing_info" ? Info : TriangleAlert;
  return (
    <div className={`flex gap-2 rounded-xl border px-3 py-2 text-xs leading-snug ${tone}`} data-testid="report-banner">
      <Icon className="mt-[1px] size-3.5 shrink-0" />
      <div className="min-w-0">
        <span className="font-semibold">{REPORT_SHORT[report.kind]}</span>
        {report.effectiveDate && <span className="font-semibold"> · from {formatShortDate(report.effectiveDate)}</span>}
        <span className={compact ? "line-clamp-2" : ""}>
          {" — "}
          {report.details}
        </span>
        <span className="mt-0.5 block opacity-75">
          Reported {timeAgo(report.createdAt)}
          {report.reporterName ? ` by ${report.reporterName}` : ""} · unverified
        </span>
      </div>
    </div>
  );
}
