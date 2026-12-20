import { ExternalLink, LoaderCircle, Play } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

export type ScrapeOutcome = "html_parsed" | "ai_parsed" | "bot_check" | "fetch_error" | "ai_skipped_no_key" | "incomplete";

export interface ScrapeResultView {
  venueId: string | null;
  venueName: string;
  url: string | null;
  outcome: ScrapeOutcome;
  method: "HTML" | "AI" | "None";
  eventCount: number;
  scheduleCount: number;
  extracted: string;
  note: string | null;
}

export interface ScrapeRun {
  ranAt: string;
  durationMs?: number;
  options?: { limit?: number | "all"; source?: string };
  summary: {
    total: number;
    htmlParsed: number;
    aiParsed: number;
    botCheck: number;
    fetchError: number;
    botCheckOrFetchError: number;
    usedAiFallback: number;
    skippedNoAiKey: number;
    incomplete: number;
  };
  results: ScrapeResultView[];
  aiBudget?: { maxAiCalls: number; used: number };
}

type Batch = "quick" | "all";

const OUTCOME: Record<ScrapeOutcome, { label: string; className: string }> = {
  html_parsed: { label: "Parsed by HTML", className: "bg-sage-soft text-sage" },
  ai_parsed: { label: "AI Fallback", className: "bg-plum-soft text-plum" },
  bot_check: { label: "Bot Check", className: "bg-mustard-soft text-ink" },
  fetch_error: { label: "Fetch Error", className: "bg-alert-soft text-alert" },
  ai_skipped_no_key: { label: "Incomplete · No AI Key", className: "bg-ocean-soft text-ocean" },
  incomplete: { label: "Incomplete", className: "bg-paper-2 text-ink-2" },
};

function when(iso: string | null | undefined): string {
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

function Stat({ label, value, tone }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-2xl border border-line bg-card px-4 py-3 shadow-[var(--shadow-card)]" data-testid="scraper-stat">
      <div className={`font-display text-2xl font-semibold ${tone ?? "text-ink"}`}>{value}</div>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-3">{label}</div>
    </div>
  );
}

export function ScraperPanel({
  request,
  onUnauthorized,
}: {
  request: <T>(path: string, init?: RequestInit) => Promise<T>;
  onUnauthorized: () => void;
}) {
  const [run, setRun] = useState<ScrapeRun | null>(null);
  const [loadingLast, setLoadingLast] = useState(true);
  const [running, setRunning] = useState(false);
  const [batch, setBatch] = useState<Batch>("quick");
  const [error, setError] = useState<string | null>(null);

  const handleError = useCallback(
    (err: unknown, fallback: string) => {
      if (err && typeof err === "object" && "status" in err && (err as { status: number }).status === 401) onUnauthorized();
      else setError(err instanceof Error ? err.message : fallback);
    },
    [onUnauthorized],
  );

  useEffect(() => {
    let cancelled = false;
    request<{ run: ScrapeRun | null; running: boolean }>("/api/admin/scrape/last")
      .then((body) => {
        if (cancelled) return;
        setRun(body.run);
        if (body.running) setRunning(true);
      })
      .catch((err) => !cancelled && handleError(err, "Couldn't load the last scraper run"))
      .finally(() => !cancelled && setLoadingLast(false));
    return () => {
      cancelled = true;
    };
  }, [request, handleError]);

  const runScraper = async () => {
    setRunning(true);
    setError(null);
    try {
      const body = await request<{ run: ScrapeRun }>("/api/admin/scrape", {
        method: "POST",
        body: JSON.stringify({ limit: batch === "all" ? "all" : 8 }),
      });
      setRun(body.run);
    } catch (err) {
      handleError(err, "The scraper run failed");
    } finally {
      setRunning(false);
    }
  };

  const s = run?.summary;

  return (
    <section data-testid="admin-scraper" className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line bg-card p-4 shadow-[var(--shadow-card)]">
        <div>
          <h2 className="font-display text-lg font-semibold">Hybrid venue scraper</h2>
          <p className="text-sm text-ink-2">
            Reads each approved venue's calendar with the plain HTML parser; AI only kicks in when a page fails or is incomplete.
          </p>
          <p className="mt-1 text-xs text-ink-3" data-testid="scraper-last-run">
            {loadingLast
              ? "Loading last run…"
              : run
                ? `Last run ${when(run.ranAt)} CT${run.durationMs != null ? ` · ${(run.durationMs / 1000).toFixed(1)}s` : ""}${
                    run.options?.limit != null ? ` · ${run.options.limit === "all" ? "all venues" : `limit ${run.options.limit}`}` : ""
                  }`
                : "No scraper run yet."}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="sr-only" htmlFor="scraper-batch">
            Batch size
          </label>
          <select
            id="scraper-batch"
            data-testid="scraper-batch"
            value={batch}
            disabled={running}
            onChange={(e) => setBatch(e.target.value as Batch)}
            className="field rounded-full py-2 text-sm"
          >
            <option value="quick">Quick batch (8 venues)</option>
            <option value="all">All venues</option>
          </select>
          <button
            type="button"
            data-testid="scraper-run"
            disabled={running}
            onClick={() => void runScraper()}
            className="inline-flex items-center gap-1.5 rounded-full bg-ember px-4 py-2 text-sm font-semibold text-white hover:bg-ember-dark disabled:opacity-70"
          >
            {running ? <LoaderCircle className="size-4 animate-spin" /> : <Play className="size-4" />}
            {running ? "Running scraper…" : "Run Scraper"}
          </button>
        </div>
      </div>

      {running && (
        <p className="flex items-center gap-2 rounded-xl bg-mustard-soft px-4 py-2 text-sm text-ink" data-testid="scraper-running">
          <LoaderCircle className="size-4 animate-spin" /> Fetching venue pages one at a time — this can take a minute
          {batch === "all" ? " or two for all venues" : ""}.
        </p>
      )}
      {error && (
        <p className="rounded-xl bg-alert-soft px-4 py-2 text-sm font-medium text-alert" data-testid="scraper-error">
          {error}
        </p>
      )}

      {s && (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          <Stat label="Total Checked" value={s.total} />
          <Stat label="Parsed (Plain HTML)" value={s.htmlParsed} tone="text-sage" />
          <Stat label="Bot Check / Fetch Error" value={s.botCheckOrFetchError} tone="text-alert" />
          <Stat label="Used AI Fallback" value={s.usedAiFallback} tone="text-plum" />
          <Stat label="Skipped (No AI Key)" value={s.skippedNoAiKey} tone="text-ocean" />
        </div>
      )}

      {run && run.results.length > 0 ? (
        <div className="overflow-x-auto rounded-2xl border border-line bg-card shadow-[var(--shadow-card)]">
          <table className="w-full min-w-[640px] text-left text-sm" data-testid="scraper-results">
            <thead className="border-b border-line text-[11px] font-semibold uppercase tracking-wide text-ink-3">
              <tr>
                <th className="px-4 py-3">Venue</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Method</th>
                <th className="px-4 py-3">Extracted</th>
              </tr>
            </thead>
            <tbody>
              {run.results.map((r, i) => {
                const o = OUTCOME[r.outcome] ?? OUTCOME.incomplete;
                return (
                  <tr key={`${r.venueId ?? "row"}-${i}`} className="border-b border-line align-top last:border-0" data-outcome={r.outcome}>
                    <td className="px-4 py-3">
                      <div className="font-semibold text-ink">{r.venueName}</div>
                      {r.url && (
                        <a
                          href={r.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex max-w-[260px] items-center gap-1 truncate text-xs text-ocean underline-offset-2 hover:underline"
                        >
                          <span className="truncate">{r.url.replace(/^https?:\/\/(www\.)?/, "")}</span>
                          <ExternalLink className="size-3 shrink-0" />
                        </a>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span className={`inline-block whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold ${o.className}`}>{o.label}</span>
                    </td>
                    <td className="px-4 py-3 text-ink-2">{r.method}</td>
                    <td className="px-4 py-3 text-ink-2">
                      {r.extracted && <div className="text-ink">{r.extracted}</div>}
                      {r.note && <div className="text-xs text-ink-3">{r.note}</div>}
                      {!r.extracted && !r.note && "—"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        !loadingLast &&
        !running && (
          <p className="rounded-2xl border border-dashed border-line-2 px-4 py-8 text-center text-sm text-ink-2">
            No scraper results yet — press Run Scraper to check venue calendars.
          </p>
        )
      )}
    </section>
  );
}
