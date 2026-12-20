// SwingDanceSpot admin scraper: runs the hybrid venue scraper (plain HTML first, AI only on
// failure/incomplete) for approved venues and keeps the last run for the /admin Scraper tab.
import fs from "node:fs";
import path from "node:path";
import type { Venue } from "../shared/types";

export type ScrapeOutcome = "html_parsed" | "ai_parsed" | "bot_check" | "fetch_error" | "ai_skipped_no_key" | "incomplete";

export interface ScrapeRunOptions {
  limit?: number | "all";
  maxAiCalls?: number;
  allowAiFallback?: boolean;
}

interface RawResult {
  venueId: string | null;
  venueName: string | null;
  urls?: string[];
  fetches?: { url: string; status: number | null; ok: boolean; error: string | null }[];
  parseQuality: string;
  strategies?: string[];
  source?: string;
  events?: { title?: string | null; date?: string | null; startTime?: string | null }[];
  recurringSchedule?: { days?: string[]; day?: string; startTime?: string | null; endTime?: string | null; label?: string | null }[];
  coverCharge?: string[] | string | null;
  error?: string | null;
  ai?: { attempted?: boolean; status?: string; reason?: string };
  aiData?: {
    upcomingEvents?: { title?: string | null; date?: string | null }[];
    recurringSchedule?: { days?: string[]; day?: string; startTime?: string | null }[];
    coverCharge?: string | null;
  };
  [key: string]: unknown;
}

export interface ScrapeResultView {
  venueId: string | null;
  venueName: string;
  url: string | null;
  outcome: ScrapeOutcome;
  method: "HTML" | "AI" | "None";
  parseQuality: string;
  eventCount: number;
  scheduleCount: number;
  extracted: string;
  note: string | null;
  aiStatus: string | null;
}

export interface ScrapeSummary {
  total: number;
  htmlParsed: number;
  aiParsed: number;
  botCheck: number;
  fetchError: number;
  botCheckOrFetchError: number;
  usedAiFallback: number;
  skippedNoAiKey: number;
  incomplete: number;
}

export interface ScrapeRun {
  ranAt: string;
  durationMs?: number;
  options?: Record<string, unknown>;
  summary: ScrapeSummary;
  results: ScrapeResultView[];
  aiBudget?: { maxAiCalls: number; used: number };
  venuesWithUrls?: number;
}

type ScrapeVenuesFn = (
  venues: { id: string; name: string; website: string | null; calendarUrl: string | null }[],
  options: { allowAiFallback?: boolean; maxAiCalls?: number },
) => Promise<{ results: RawResult[]; metrics: Record<string, number>; aiBudget: { maxAiCalls: number; used: number } }>;

export const DEFAULT_LAST_RUN_FILE = path.resolve(process.cwd(), "server/scraper/last-run.json");
const HYBRID_MODULE = path.resolve(process.cwd(), "server/scraper/hybridScraper.js");

/**
 * Loads the plain-JS hybrid scraper at runtime. A variable specifier keeps esbuild from
 * inlining it into dist/server/index.js and keeps tsc from needing types for the .js module.
 */
async function loadHybridScraper(): Promise<ScrapeVenuesFn> {
  const mod = (await import(/* @vite-ignore */ HYBRID_MODULE)) as {
    scrapeVenuesHybrid?: ScrapeVenuesFn;
    scrapeVenues?: ScrapeVenuesFn;
  };
  const fn = mod.scrapeVenuesHybrid ?? mod.scrapeVenues;
  if (!fn) throw new Error("Hybrid scraper module does not export scrapeVenuesHybrid");
  return fn;
}

function isBotCheck(r: RawResult): boolean {
  if (/bot_challenge|bot check|captcha|cloudflare/i.test(r.error ?? "")) return true;
  return (r.fetches ?? []).some((f) => /bot_challenge|captcha/i.test(f.error ?? ""));
}

export function classifyOutcome(r: RawResult): ScrapeOutcome {
  if (r.parseQuality === "complete" && r.source !== "ai") return "html_parsed";
  if (r.source === "ai") return "ai_parsed";
  if (r.parseQuality === "fetch_error") return isBotCheck(r) ? "bot_check" : "fetch_error";
  if (r.ai?.status === "skipped_no_api_key") return "ai_skipped_no_key";
  return "incomplete";
}

function scheduleLabel(s: { days?: string[]; day?: string; startTime?: string | null; endTime?: string | null; label?: string | null }): string {
  const days = Array.isArray(s.days) && s.days.length ? s.days.map((d) => d.slice(0, 3)).join("/") : s.day ?? "";
  const time = s.startTime ? s.startTime + (s.endTime ? "–" + s.endTime : "") : "";
  return [days, time].filter(Boolean).join(" ") || s.label || "";
}

function plural(n: number, word: string): string {
  return n + " " + word + (n === 1 ? "" : "s");
}

export function toResultView(r: RawResult): ScrapeResultView {
  const outcome = classifyOutcome(r);
  const aiEvents = r.aiData?.upcomingEvents ?? [];
  const aiSchedule = r.aiData?.recurringSchedule ?? [];
  const useAi = outcome === "ai_parsed";
  const events = useAi && aiEvents.length ? aiEvents : r.events ?? [];
  const schedule = useAi && aiSchedule.length ? aiSchedule : r.recurringSchedule ?? [];
  const method: ScrapeResultView["method"] =
    outcome === "html_parsed" ? "HTML" : outcome === "ai_parsed" ? "AI" : r.ai?.attempted ? "AI" : "None";

  const parts: string[] = [];
  if (events.length) {
    const first = events[0];
    const sample = first?.title ? " (e.g. " + [first.title, first.date].filter(Boolean).join(", ") + ")" : "";
    parts.push(plural(events.length, "event") + sample);
  }
  if (schedule.length) {
    const labels = [...new Set(schedule.map(scheduleLabel).filter(Boolean))].slice(0, 3);
    parts.push(plural(schedule.length, "recurring time") + (labels.length ? ": " + labels.join("; ") : ""));
  }
  const cover = Array.isArray(r.coverCharge) ? r.coverCharge[0] : r.coverCharge ?? r.aiData?.coverCharge ?? null;
  if (cover) parts.push("Cover: " + cover);

  let note: string | null = null;
  if (outcome === "bot_check") note = "Blocked by a bot check — " + (r.error ?? "challenge page returned");
  else if (outcome === "fetch_error") note = r.error ?? "Page could not be fetched";
  else if (outcome === "ai_skipped_no_key") note = "HTML parse " + r.parseQuality + "; AI fallback skipped (no AI API key configured)";
  else if (outcome === "incomplete")
    note = "HTML parse " + r.parseQuality + (r.ai?.status && r.ai.status !== "not_needed" ? "; AI: " + r.ai.status.replace(/_/g, " ") : "");

  return {
    venueId: r.venueId ?? null,
    venueName: r.venueName ?? r.urls?.[0] ?? "Unknown venue",
    url: r.urls?.[0] ?? null,
    outcome,
    method,
    parseQuality: r.parseQuality,
    eventCount: events.length,
    scheduleCount: schedule.length,
    extracted: parts.join(" · "),
    note,
    aiStatus: r.ai?.status ?? null,
  };
}

export function summarize(results: ScrapeResultView[], raw: RawResult[]): ScrapeSummary {
  const count = (o: ScrapeOutcome) => results.filter((r) => r.outcome === o).length;
  const botCheck = count("bot_check");
  const fetchError = count("fetch_error");
  return {
    total: results.length,
    htmlParsed: count("html_parsed"),
    aiParsed: count("ai_parsed"),
    botCheck,
    fetchError,
    botCheckOrFetchError: botCheck + fetchError,
    usedAiFallback: raw.filter((r) => r.ai?.attempted).length,
    skippedNoAiKey: count("ai_skipped_no_key"),
    incomplete: count("incomplete"),
  };
}

/** Accepts both the admin run format and the older CLI format written by run.js. */
export function normalizeRun(saved: unknown): ScrapeRun | null {
  if (!saved || typeof saved !== "object") return null;
  const obj = saved as Record<string, unknown>;
  const rawResults = Array.isArray(obj.results) ? (obj.results as RawResult[]) : [];
  if (Array.isArray(obj.results) && obj.summary && typeof obj.ranAt === "string" && (rawResults.length === 0 || "outcome" in (rawResults[0] as object))) {
    return obj as unknown as ScrapeRun;
  }
  const results = rawResults.map(toResultView);
  return {
    ranAt: typeof obj.ranAt === "string" ? obj.ranAt : "",
    durationMs: typeof obj.durationMs === "number" ? obj.durationMs : undefined,
    options: { ...(obj.options as Record<string, unknown> | undefined), source: "cli" },
    summary: summarize(results, rawResults),
    results,
    aiBudget: obj.aiBudget as ScrapeRun["aiBudget"],
  };
}

export function readLastRun(file = DEFAULT_LAST_RUN_FILE): ScrapeRun | null {
  try {
    return normalizeRun(JSON.parse(fs.readFileSync(file, "utf8")));
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
    if (error instanceof SyntaxError) return null;
    throw error;
  }
}

function writeLastRun(file: string, run: ScrapeRun) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + ".tmp";
  fs.writeFileSync(tmp, JSON.stringify(run, null, 2));
  fs.renameSync(tmp, file);
}

export interface ScraperDeps {
  lastRunFile?: string;
  /** Test hook: replace the real hybrid scraper. */
  scrapeVenues?: ScrapeVenuesFn;
}

export function createAdminScraper(deps: ScraperDeps = {}) {
  const file = deps.lastRunFile ?? DEFAULT_LAST_RUN_FILE;
  let scrapeInProgress = false;

  async function run(venues: Venue[], options: ScrapeRunOptions): Promise<ScrapeRun> {
    const limit = options.limit === undefined ? 8 : options.limit;
    const withUrls = venues
      .filter((v) => v.calendarUrl || v.website)
      .map((v) => ({ id: v.id, name: v.name, website: v.website ?? null, calendarUrl: v.calendarUrl ?? null }));
    const selected = limit === "all" || limit === 0 ? withUrls : withUrls.slice(0, limit);
    const scrape = deps.scrapeVenues ?? (await loadHybridScraper());
    const started = Date.now();
    const { results: raw, aiBudget } = await scrape(selected, {
      allowAiFallback: options.allowAiFallback ?? true,
      maxAiCalls: options.maxAiCalls ?? 5,
    });
    const results = raw.map(toResultView);
    const runResult: ScrapeRun = {
      ranAt: new Date().toISOString(),
      durationMs: Date.now() - started,
      options: {
        limit: limit === "all" || limit === 0 ? "all" : limit,
        maxAiCalls: options.maxAiCalls ?? 5,
        allowAiFallback: options.allowAiFallback ?? true,
        source: "admin",
      },
      summary: summarize(results, raw),
      results,
      aiBudget,
      venuesWithUrls: withUrls.length,
    };
    writeLastRun(file, runResult);
    return runResult;
  }

  return {
    isRunning: () => scrapeInProgress,
    lastRun: () => readLastRun(file),
    /** Returns null when a run is already in progress. */
    async tryRun(venues: Venue[], options: ScrapeRunOptions): Promise<ScrapeRun | null> {
      if (scrapeInProgress) return null;
      scrapeInProgress = true;
      try {
        return await run(venues, options);
      } finally {
        scrapeInProgress = false;
      }
    },
  };
}

export type AdminScraper = ReturnType<typeof createAdminScraper>;
