import {
  ArrowLeft,
  Check,
  Clock,
  ExternalLink,
  LoaderCircle,
  Lock,
  LogOut,
  Mail,
  MapPin,
  RefreshCw,
  X,
} from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import type { AdminReport, AdminSubmission, ModerationStatus, SubmissionFilter } from "../../shared/types";
import { CONTACT_TOPIC_OPTIONS, type ContactCounts, type ContactMessage, type ContactStatus } from "../../shared/contact";
import { useToast } from "../components/Toasts";
import { ScraperPanel } from "./ScraperPanel";
import { BrandLogo } from "../components/BrandLogo";

const PASS_KEY = "swingmap.adminPasscode";

type Tab = SubmissionFilter | "reports" | "messages" | "scraper";
type MessageFilter = ContactStatus | "all";
type Counts = Record<ModerationStatus, number>;

class AdminError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

function readStoredPasscode(): string {
  try {
    return sessionStorage.getItem(PASS_KEY) ?? "";
  } catch {
    return "";
  }
}

function storePasscode(value: string | null) {
  try {
    if (value) sessionStorage.setItem(PASS_KEY, value);
    else sessionStorage.removeItem(PASS_KEY);
  } catch {
    /* ignore */
  }
}

async function adminRequest<T>(path: string, passcode: string, init: RequestInit = {}): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, {
      ...init,
      headers: { "content-type": "application/json", "x-admin-passcode": passcode, ...(init.headers ?? {}) },
    });
  } catch {
    throw new AdminError("Can't reach SwingDanceSpot right now — check your connection.", 0);
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  if (!res.ok) throw new AdminError(body.error ?? `Request failed (${res.status})`, res.status);
  return body as T;
}

function when(iso: string | null): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString("en-US", {
    timeZone: "America/Chicago",
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

const REPORT_LABELS: Record<string, string> = {
  night_change: "Night changed",
  time_change: "Time changed",
  moved: "Moved",
  cancelled: "Cancelled",
  paused: "Paused",
  missing_info: "Missing info",
  other: "Other",
};

const MUSIC_LABELS: Record<string, string> = { live_band: "Live band", dj: "DJ", both: "Live band + DJ" };

function StatusPill({ status }: { status: ModerationStatus }) {
  const styles: Record<ModerationStatus, string> = {
    pending: "bg-mustard-soft text-ink",
    approved: "bg-sage-soft text-sage",
    rejected: "bg-alert-soft text-alert",
  };
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${styles[status]}`}>{status}</span>
  );
}

function Detail({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div>
      <dt className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">{label}</dt>
      <dd className="mt-0.5 text-sm text-ink">{children}</dd>
    </div>
  );
}

function SubmissionCard({
  sub,
  busy,
  onApprove,
  onReject,
}: {
  sub: AdminSubmission;
  busy: boolean;
  onApprove: (id: string) => void;
  onReject: (id: string, note: string) => void;
}) {
  const [rejecting, setRejecting] = useState(false);
  const [note, setNote] = useState("");
  const website = sub.website;
  const video = sub.youtubeVideos[0];

  return (
    <article
      data-testid="admin-submission"
      data-status={sub.moderationStatus}
      className="rounded-2xl border border-line bg-card p-4 shadow-[var(--shadow-card)] sm:p-5"
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-display text-xl font-semibold">{sub.name}</h3>
          <p className="text-sm text-ink-2">Organized by {sub.organizer}</p>
        </div>
        <StatusPill status={sub.moderationStatus} />
      </div>

      <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        <Detail label="Where">
          <span className="inline-flex items-start gap-1">
            <MapPin className="mt-0.5 size-3.5 shrink-0 text-ink-3" />
            <span>
              {sub.address}
              <br />
              {sub.city}, {sub.state || "TX"}
              {sub.locationApproximate && <span className="text-ink-3"> (approx. location)</span>}
            </span>
          </span>
        </Detail>
        <Detail label="Schedule">{sub.schedule.scheduleSummary}</Detail>
        <Detail label="Styles">{sub.styles.join(", ") || "—"}</Detail>
        <Detail label="Music">
          {sub.musicType === null ? "Not listed" : MUSIC_LABELS[sub.musicType] ?? sub.musicType}
          {sub.musicNotes ? ` — ${sub.musicNotes}` : ""}
        </Detail>
        <Detail label="Beginner lesson">
          {sub.beginnerLesson ? "Yes" : "No"}
          {sub.lessonNotes ? ` — ${sub.lessonNotes}` : ""}
        </Detail>
        <Detail label="Cover">{sub.coverCharge ?? "—"}</Detail>
        <Detail label="Links">
          <span className="flex flex-wrap gap-3">
            {website ? (
              <a className="inline-flex items-center gap-1 text-ocean underline-offset-2 hover:underline" href={website} target="_blank" rel="noreferrer">
                Website <ExternalLink className="size-3" />
              </a>
            ) : null}
            {video ? (
              <a className="inline-flex items-center gap-1 text-ocean underline-offset-2 hover:underline" href={video.url} target="_blank" rel="noreferrer">
                YouTube <ExternalLink className="size-3" />
              </a>
            ) : null}
            {!website && !video && "—"}
          </span>
        </Detail>
        <Detail label="Submitted by">{sub.submittedBy ?? "Anonymous"}</Detail>
        <Detail label="Submitted">
          <span className="inline-flex items-center gap-1">
            <Clock className="size-3.5 text-ink-3" /> {when(sub.submittedAt)} CT
          </span>
        </Detail>
      </dl>

      {sub.description && <p className="mt-3 text-sm text-ink-2">{sub.description}</p>}

      {sub.moderationStatus !== "pending" && (
        <p className="mt-3 text-xs text-ink-3">
          Reviewed {when(sub.reviewedAt)} CT
          {sub.reviewNote ? ` · Note: ${sub.reviewNote}` : ""}
        </p>
      )}

      <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-line pt-4">
        {sub.moderationStatus !== "approved" && (
          <button
            type="button"
            disabled={busy}
            data-testid="admin-approve"
            onClick={() => onApprove(sub.id)}
            className="inline-flex items-center gap-1.5 rounded-full bg-sage px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
          >
            <Check className="size-4" /> Approve
          </button>
        )}
        {sub.moderationStatus !== "rejected" && !rejecting && (
          <button
            type="button"
            disabled={busy}
            data-testid="admin-reject"
            onClick={() => setRejecting(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-alert/40 px-4 py-2 text-sm font-semibold text-alert hover:bg-alert-soft disabled:opacity-60"
          >
            <X className="size-4" /> Reject
          </button>
        )}
        {rejecting && (
          <form
            className="flex w-full flex-wrap items-center gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              onReject(sub.id, note.trim());
              setRejecting(false);
            }}
          >
            <input
              className="field min-w-0 flex-1"
              placeholder="Optional note (e.g. duplicate, not a swing dance)"
              value={note}
              maxLength={500}
              autoFocus
              data-testid="admin-reject-note"
              onChange={(e) => setNote(e.target.value)}
            />
            <button
              type="submit"
              disabled={busy}
              data-testid="admin-reject-confirm"
              className="rounded-full bg-alert px-4 py-2 text-sm font-semibold text-white hover:opacity-90 disabled:opacity-60"
            >
              Confirm reject
            </button>
            <button
              type="button"
              onClick={() => setRejecting(false)}
              className="rounded-full px-3 py-2 text-sm font-semibold text-ink-2 hover:bg-paper-2"
            >
              Cancel
            </button>
          </form>
        )}
      </div>
    </article>
  );
}

function ReportCard({ report }: { report: AdminReport }) {
  return (
    <article data-testid="admin-report" className="rounded-2xl border border-line bg-card p-4 shadow-[var(--shadow-card)]">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="font-semibold">{report.venueName}</h3>
          <p className="text-xs text-ink-3">
            {report.venueCity}{!report.venueVisible && " · venue not public"}
          </p>
        </div>
        <span className="rounded-full bg-ocean-soft px-2 py-0.5 text-xs font-semibold text-ocean">
          {REPORT_LABELS[report.kind] ?? report.kind}
        </span>
      </div>
      <p className="mt-2 text-sm text-ink">{report.details}</p>
      <p className="mt-2 text-xs text-ink-3">
        {report.field ? `Field: ${report.field} · ` : ""}
        {report.effectiveDate ? `Effective ${report.effectiveDate} · ` : ""}
        {report.reporterName ? `From ${report.reporterName} · ` : ""}
        {when(report.createdAt)} CT
      </p>
    </article>
  );
}


const TOPIC_LABELS: Record<string, string> = Object.fromEntries(CONTACT_TOPIC_OPTIONS.map((o) => [o.value, o.label]));

function MessageCard({
  msg,
  busy,
  onStatus,
  onDelete,
}: {
  msg: ContactMessage;
  busy: boolean;
  onStatus: (id: string, status: ContactStatus) => void;
  onDelete: (id: string) => void;
}) {
  const statusStyles: Record<ContactStatus, string> = {
    unread: "bg-mustard-soft text-ink",
    read: "bg-ocean-soft text-ocean",
    resolved: "bg-sage-soft text-sage",
  };
  return (
    <article
      data-testid="admin-message"
      data-status={msg.status}
      className={`rounded-2xl border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5 ${
        msg.status === "unread" ? "border-mustard/70" : "border-line"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 font-display text-xl font-semibold">
            {msg.status === "unread" && <span className="size-2.5 shrink-0 rounded-full bg-ember" aria-label="Unread" />}
            {msg.name}
          </h3>
          <a href={`mailto:${msg.email}`} className="inline-flex items-center gap-1 text-sm font-medium text-ocean underline-offset-4 hover:underline">
            <Mail className="size-3.5" /> {msg.email}
          </a>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="rounded-full bg-plum-soft px-2 py-0.5 text-xs font-semibold text-plum">
            {TOPIC_LABELS[msg.topic] ?? msg.topic}
          </span>
          <span className={`rounded-full px-2 py-0.5 text-xs font-semibold capitalize ${statusStyles[msg.status]}`}>{msg.status}</span>
        </div>
      </div>
      <p className="mt-3 whitespace-pre-wrap break-words text-sm text-ink">{msg.message}</p>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs text-ink-3">
          {when(msg.createdAt)} CT{msg.readAt ? ` · read ${when(msg.readAt)} CT` : ""}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {msg.status === "unread" && (
            <button
              type="button"
              disabled={busy}
              data-testid="message-mark-read"
              onClick={() => onStatus(msg.id, "read")}
              className="rounded-full border border-line-2 px-3 py-1.5 text-xs font-semibold text-ink-2 hover:border-ink hover:text-ink disabled:opacity-60"
            >
              Mark Read
            </button>
          )}
          {msg.status !== "unread" && (
            <button
              type="button"
              disabled={busy}
              data-testid="message-mark-unread"
              onClick={() => onStatus(msg.id, "unread")}
              className="rounded-full border border-line-2 px-3 py-1.5 text-xs font-semibold text-ink-2 hover:border-ink hover:text-ink disabled:opacity-60"
            >
              Mark Unread
            </button>
          )}
          {msg.status !== "resolved" && (
            <button
              type="button"
              disabled={busy}
              data-testid="message-resolve"
              onClick={() => onStatus(msg.id, "resolved")}
              className="inline-flex items-center gap-1 rounded-full bg-sage px-3 py-1.5 text-xs font-semibold text-white hover:opacity-90 disabled:opacity-60"
            >
              <Check className="size-3.5" /> Resolve
            </button>
          )}
          <button
            type="button"
            disabled={busy}
            data-testid="message-delete"
            onClick={() => onDelete(msg.id)}
            className="rounded-full px-3 py-1.5 text-xs font-semibold text-alert hover:bg-alert-soft disabled:opacity-60"
          >
            Delete
          </button>
        </div>
      </div>
    </article>
  );
}

export function AdminPage() {
  const toast = useToast();
  const [passcode, setPasscode] = useState(readStoredPasscode);
  const [unlocked, setUnlocked] = useState(false);
  const [checking, setChecking] = useState(Boolean(readStoredPasscode()));
  const [unlockError, setUnlockError] = useState<string | null>(null);
  // null = still asking the server; false = passwordless admin (default); true = passcode gate on.
  const [passcodeRequired, setPasscodeRequired] = useState<boolean | null>(null);
  const [tab, setTab] = useState<Tab>("pending");
  const [submissions, setSubmissions] = useState<AdminSubmission[]>([]);
  const [counts, setCounts] = useState<Counts>({ pending: 0, approved: 0, rejected: 0 });
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ContactMessage[]>([]);
  const [messageCounts, setMessageCounts] = useState<ContactCounts>({ unread: 0, read: 0, resolved: 0, total: 0 });
  const [messageFilter, setMessageFilter] = useState<MessageFilter>("all");

  useEffect(() => {
    document.title = "Moderation · SwingDanceSpot";
  }, []);

  const lock = useCallback((message?: string) => {
    storePasscode(null);
    setPasscode("");
    setUnlocked(false);
    setUnlockError(message ?? null);
  }, []);

  const load = useCallback(
    async (code: string, which: Tab) => {
      setLoading(true);
      try {
        if (which === "messages") {
          const [m, sub] = await Promise.all([
            adminRequest<{ messages: ContactMessage[]; counts: ContactCounts }>(
              `/api/admin/contact?status=${messageFilter}`,
              code,
            ),
            adminRequest<{ counts: Counts }>("/api/admin/submissions?status=pending", code),
          ]);
          setMessages(m.messages);
          setMessageCounts(m.counts);
          setCounts(sub.counts);
        } else if (which === "reports") {
          const [r, s] = await Promise.all([
            adminRequest<{ reports: AdminReport[] }>("/api/admin/reports", code),
            adminRequest<{ counts: Counts }>("/api/admin/submissions?status=pending", code),
          ]);
          setReports(r.reports);
          setCounts(s.counts);
        } else {
          const s = await adminRequest<{ submissions: AdminSubmission[]; counts: Counts }>(
            `/api/admin/submissions?status=${which}`,
            code,
          );
          setSubmissions(s.submissions);
          setCounts(s.counts);
        }
        setUnlocked(true);
        return true;
      } catch (error) {
        if (error instanceof AdminError && error.status === 401) {
          lock(readStoredPasscode() || code ? "That passcode isn't right." : undefined);
        } else {
          toast.show(error instanceof Error ? error.message : "Couldn't load the queue", "error");
        }
        return false;
      } finally {
        setLoading(false);
        setChecking(false);
      }
    },
    [lock, toast, messageFilter],
  );

  // Keep the Messages tab badge fresh whichever tab is open.
  useEffect(() => {
    if (!unlocked) return;
    const code = readStoredPasscode() || passcode;
    adminRequest<{ counts: ContactCounts }>("/api/admin/contact?status=all", code)
      .then((m) => setMessageCounts(m.counts))
      .catch(() => undefined);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unlocked, tab]);

  useEffect(() => {
    if (unlocked && tab === "messages") void load(readStoredPasscode() || passcode, "messages");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [messageFilter]);

  const updateMessage = async (id: string, status: ContactStatus) => {
    setBusyId(id);
    const code = readStoredPasscode() || passcode;
    try {
      await adminRequest(`/api/admin/contact/${encodeURIComponent(id)}`, code, {
        method: "PATCH",
        body: JSON.stringify({ status }),
      });
      await load(code, "messages");
    } catch (error) {
      if (error instanceof AdminError && error.status === 401) lock("Session expired — enter the passcode again.");
      else toast.show(error instanceof Error ? error.message : "Couldn't update that message", "error");
    } finally {
      setBusyId(null);
    }
  };

  const deleteMessage = async (id: string) => {
    if (!window.confirm("Delete this message permanently?")) return;
    setBusyId(id);
    const code = readStoredPasscode() || passcode;
    try {
      await adminRequest(`/api/admin/contact/${encodeURIComponent(id)}`, code, { method: "DELETE" });
      toast.show("Message deleted.");
      await load(code, "messages");
    } catch (error) {
      if (error instanceof AdminError && error.status === 401) lock("Session expired — enter the passcode again.");
      else toast.show(error instanceof Error ? error.message : "Couldn't delete that message", "error");
    } finally {
      setBusyId(null);
    }
  };

  useEffect(() => {
    let cancelled = false;
    (async () => {
      let required = true;
      try {
        const res = await fetch("/api/admin/status", { headers: { "x-admin-passcode": readStoredPasscode() } });
        if (res.ok) {
          const body = (await res.json()) as { passcodeRequired?: boolean };
          required = body.passcodeRequired === true;
        }
      } catch {
        /* fall back to the passcode prompt */
      }
      if (cancelled) return;
      setPasscodeRequired(required);
      if (!required) {
        await load("", "pending");
        return;
      }
      const stored = readStoredPasscode();
      if (stored) void load(stored, "pending");
      else setChecking(false);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const unlock = async (event: FormEvent) => {
    event.preventDefault();
    const code = passcode.trim();
    if (!code) return;
    setUnlockError(null);
    setChecking(true);
    if (await load(code, tab)) storePasscode(code);
  };

  const switchTab = (next: Tab) => {
    setTab(next);
    if (next !== "scraper") void load(passcode || readStoredPasscode(), next);
  };

  const review = async (id: string, action: "approve" | "reject", note?: string) => {
    setBusyId(id);
    const code = readStoredPasscode() || passcode;
    try {
      await adminRequest(`/api/admin/submissions/${encodeURIComponent(id)}/${action}`, code, {
        method: "POST",
        body: JSON.stringify(action === "reject" && note ? { note } : {}),
      });
      toast.show(action === "approve" ? "Approved — it's now on the public map." : "Rejected — it stays hidden.");
      await load(code, tab);
    } catch (error) {
      if (error instanceof AdminError && error.status === 401) lock("Session expired — enter the passcode again.");
      else toast.show(error instanceof Error ? error.message : "Couldn't save that", "error");
    } finally {
      setBusyId(null);
    }
  };

  const tabs: { key: Tab; label: string; badge?: number }[] = [
    { key: "pending", label: "Pending", badge: counts.pending },
    { key: "approved", label: "Approved", badge: counts.approved },
    { key: "rejected", label: "Rejected", badge: counts.rejected },
    { key: "reports", label: "Schedule Reports" },
    { key: "messages", label: "Messages", badge: messageCounts.unread > 0 ? messageCounts.unread : undefined },
    { key: "scraper", label: "Scraper" },
  ];

  return (
    <div className="min-h-dvh bg-paper text-ink">
      <header className="border-b border-line bg-card">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-3">
          <div className="flex items-center gap-2.5 sm:gap-4">
            <a href="/" data-testid="admin-back" className="inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap text-sm font-semibold text-ink-2 hover:text-ink">
              <ArrowLeft className="size-4" /> Back to Map
            </a>
            <BrandLogo className="h-[34px] w-auto" />
            <h1 className="whitespace-nowrap font-display text-lg font-semibold italic sm:text-xl">
              SwingDance<span className="not-italic text-ember">Spot</span>{" "}
              <span className="hidden not-italic font-sans text-base font-semibold text-ink-2 sm:inline">· Moderation</span>
            </h1>
          </div>
          {unlocked && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => {
                  if (tab !== "scraper") void load(readStoredPasscode() || passcode, tab);
                }}
                className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-ink-2 hover:bg-paper-2"
              >
                <RefreshCw className={`size-4 ${loading ? "animate-spin" : ""}`} /> Refresh
              </button>
              {passcodeRequired && (
                <button
                  type="button"
                  onClick={() => lock()}
                  className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-sm font-semibold text-ink-2 hover:bg-paper-2"
                >
                  <LogOut className="size-4" /> Lock
                </button>
              )}
            </div>
          )}
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 py-6">
        {!unlocked && passcodeRequired !== true ? (
          <p className="mt-10 text-center text-sm text-ink-2" data-testid="admin-loading">
            Loading…
          </p>
        ) : !unlocked ? (
          <form
            onSubmit={unlock}
            data-testid="admin-unlock"
            className="mx-auto mt-10 max-w-sm rounded-2xl border border-line bg-card p-6 shadow-[var(--shadow-card)]"
          >
            <div className="mb-4 flex items-center gap-2">
              <span className="grid size-9 place-items-center rounded-xl bg-ink text-mustard">
                <Lock className="size-4" />
              </span>
              <div>
                <h2 className="font-display text-lg font-semibold">Admin passcode</h2>
                <p className="text-xs text-ink-3">Review community submissions before they go live.</p>
              </div>
            </div>
            <label className="block">
              <span className="sr-only">Passcode</span>
              <input
                className="field w-full"
                type="password"
                autoComplete="current-password"
                placeholder="Enter passcode"
                value={passcode}
                data-testid="admin-passcode"
                onChange={(e) => setPasscode(e.target.value)}
              />
            </label>
            {unlockError && <p className="mt-2 text-sm font-medium text-alert">{unlockError}</p>}
            <button
              type="submit"
              disabled={checking || !passcode.trim()}
              data-testid="admin-unlock-button"
              className="mt-4 inline-flex w-full items-center justify-center gap-2 rounded-full bg-ember px-5 py-2.5 text-sm font-semibold text-white hover:bg-ember-dark disabled:opacity-60"
            >
              {checking && <LoaderCircle className="size-4 animate-spin" />}
              Unlock
            </button>
          </form>
        ) : (
          <>
            <div className="flex flex-wrap gap-1 rounded-2xl bg-paper-2 p-1" role="tablist" aria-label="Moderation queues">
              {tabs.map((t) => (
                <button
                  key={t.key}
                  type="button"
                  role="tab"
                  aria-selected={tab === t.key}
                  data-testid={`admin-tab-${t.key}`}
                  onClick={() => switchTab(t.key)}
                  className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-sm font-semibold transition ${
                    tab === t.key ? "bg-card text-ink shadow-sm" : "text-ink-2 hover:text-ink"
                  }`}
                >
                  {t.label}
                  {t.badge !== undefined && (
                    <span
                      className={`rounded-full px-1.5 text-xs ${
                        (t.key === "pending" || t.key === "messages") && t.badge > 0 ? "bg-mustard text-ink" : "bg-line text-ink-2"
                      }`}
                    >
                      {t.badge}
                    </span>
                  )}
                </button>
              ))}
            </div>

            <div className="mt-5 space-y-4">
              {tab === "scraper" ? (
                <ScraperPanel
                  request={(path, init) => adminRequest(path, readStoredPasscode() || passcode, init)}
                  onUnauthorized={() => lock("Session expired — enter the passcode again.")}
                />
              ) : tab === "messages" ? (
                <>
                  <div className="flex flex-wrap items-center gap-1.5" data-testid="message-filters">
                    {(["all", "unread", "read", "resolved"] as MessageFilter[]).map((f) => (
                      <button
                        key={f}
                        type="button"
                        onClick={() => setMessageFilter(f)}
                        aria-pressed={messageFilter === f}
                        className={`rounded-full border px-3 py-1 text-xs font-semibold capitalize ${
                          messageFilter === f ? "border-ink bg-ink text-white" : "border-line-2 text-ink-2 hover:border-ink"
                        }`}
                      >
                        {f} · {f === "all" ? messageCounts.total : messageCounts[f]}
                      </button>
                    ))}
                  </div>
                  {messages.length ? (
                    messages.map((m) => (
                      <MessageCard
                        key={m.id}
                        msg={m}
                        busy={busyId === m.id}
                        onStatus={(id, status) => void updateMessage(id, status)}
                        onDelete={(id) => void deleteMessage(id)}
                      />
                    ))
                  ) : (
                    <p className="rounded-2xl border border-dashed border-line-2 px-4 py-8 text-center text-sm text-ink-2">
                      {loading ? "Loading…" : messageFilter === "all" ? "No contact messages yet." : `No ${messageFilter} messages.`}
                    </p>
                  )}
                </>
              ) : tab === "reports" ? (
                reports.length ? (
                  reports.map((r) => <ReportCard key={r.id} report={r} />)
                ) : (
                  <p className="rounded-2xl border border-dashed border-line-2 px-4 py-8 text-center text-sm text-ink-2">
                    No community reports yet.
                  </p>
                )
              ) : submissions.length ? (
                submissions.map((s) => (
                  <SubmissionCard
                    key={s.id}
                    sub={s}
                    busy={busyId === s.id}
                    onApprove={(id) => void review(id, "approve")}
                    onReject={(id, note) => void review(id, "reject", note)}
                  />
                ))
              ) : (
                <p className="rounded-2xl border border-dashed border-line-2 px-4 py-8 text-center text-sm text-ink-2">
                  {loading ? "Loading…" : `No ${tab} submissions.`}
                </p>
              )}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
