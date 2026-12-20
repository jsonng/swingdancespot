// SwingDanceSpot hybrid scraper — orchestrator: plain HTML first, AI only on failure/incomplete.
import { scrapeVenueHtml, parseHtml } from "./htmlParser.js";
import { runAiFallback, createAiBudget, DEFAULT_MAX_AI_CALLS } from "./aiFallback.js";

export { createAiBudget };

function aiDataIsUseful(data) {
  if (!data) return false;
  const ev = (data.upcomingEvents || []).some((e) => e && (e.title || e.date));
  const rec = (data.recurringSchedule || []).some((r) => r && ((Array.isArray(r.days) && r.days.length) || r.day));
  return ev || rec || Boolean(data.coverCharge) || data.liveMusic === true;
}

/**
 * Scrapes one venue.
 * options: { allowAiFallback=true, budget, mockAiExtractor, fetchImpl, env, html (raw HTML, skips network) }
 */
export async function scrapeVenueHybrid(venue, options = {}) {
  const allowAiFallback = options.allowAiFallback !== false;
  let html;
  if (typeof options.html === "string") {
    const url = venue.url || venue.website || null;
    html = { ...parseHtml(options.html, { sourceUrl: url }), venueId: venue.id ?? null, venueName: venue.name ?? null, urls: [url].filter(Boolean), fetches: [] };
  } else {
    html = await scrapeVenueHtml(venue, options);
  }

  const result = {
    venueId: html.venueId ?? venue.id ?? null,
    venueName: html.venueName ?? venue.name ?? null,
    urls: html.urls ?? [],
    fetches: html.fetches ?? [],
    parseQuality: html.parseQuality,
    strategies: html.strategies ?? [],
    source: html.parseQuality === "fetch_error" ? "none" : "html",
    events: html.events ?? [],
    recurringSchedule: html.recurringSchedule ?? [],
    coverCharge: html.coverCharge ?? null,
    lessonTimes: html.lessonTimes ?? [],
    liveMusic: html.liveMusic ?? { mentioned: false, mentions: [] },
    error: html.error ?? null,
    ai: { attempted: false, status: "not_needed" },
  };

  const incomplete = html.parseQuality === "empty" || html.parseQuality === "partial";
  if (!incomplete) {
    if (html.parseQuality === "fetch_error") result.ai = { attempted: false, status: "skipped_fetch_error" };
    return result;
  }
  if (!allowAiFallback) {
    result.ai = { attempted: false, status: "skipped_ai_disabled" };
    return result;
  }
  const budget = options.budget;
  if (budget && budget.remaining <= 0) {
    result.ai = { attempted: false, status: "skipped_budget_capped", reason: "AI budget of " + budget.maxAiCalls + " calls exhausted" };
    return result;
  }

  const ai = await runAiFallback(
    { parseQuality: html.parseQuality, compactText: html.compactText, venueName: result.venueName, url: result.urls[0] },
    { budget, mockAiExtractor: options.mockAiExtractor, env: options.env, fetchImpl: options.aiFetchImpl },
  );
  result.ai = { attempted: ai.usedAi, ...ai };
  if (ai.status === "ai_success") {
    result.aiData = ai.data;
    if (aiDataIsUseful(ai.data)) {
      result.source = "ai";
      if (!result.coverCharge && ai.data.coverCharge) result.coverCharge = [String(ai.data.coverCharge)];
    }
  }
  return result;
}

/**
 * Scrapes many venues sequentially (polite to venue sites).
 * options: { allowAiFallback=true, maxAiCalls=5, budget, mockAiExtractor, fetchImpl, env, onProgress }
 * Returns { results, metrics, aiBudget }
 */
export async function scrapeVenuesHybrid(venues, options = {}) {
  const budget = options.budget ?? createAiBudget(options.maxAiCalls ?? DEFAULT_MAX_AI_CALLS);
  const results = [];
  for (const venue of venues) {
    const r = await scrapeVenueHybrid(venue, { ...options, budget });
    results.push(r);
    options.onProgress?.(r);
  }
  return { results, metrics: computeMetrics(results), aiBudget: { maxAiCalls: budget.maxAiCalls, used: budget.used } };
}

export function computeMetrics(results) {
  const total = results.length;
  const parsedByHtml = results.filter((r) => r.parseQuality === "complete").length;
  const triggeredAiFallback = results.filter((r) => r.ai?.attempted).length;
  const aiSucceeded = results.filter((r) => r.ai?.status === "ai_success").length;
  const aiSkippedNoKey = results.filter((r) => r.ai?.status === "skipped_no_api_key").length;
  const aiBudgetCapped = results.filter((r) => r.ai?.status === "skipped_budget_capped").length;
  const fetchErrors = results.filter((r) => r.parseQuality === "fetch_error").length;
  const htmlSuccessRate = total ? Math.round((parsedByHtml / total) * 1000) / 1000 : 0;
  const incompleteNoAi = results.filter((r) => (r.parseQuality === "empty" || r.parseQuality === "partial") && !r.ai?.attempted && r.ai?.status !== "skipped_no_api_key" && r.ai?.status !== "skipped_budget_capped").length;
  return { total, parsedByHtml, triggeredAiFallback, aiSucceeded, aiSkippedNoKey, aiBudgetCapped, fetchErrors, htmlSuccessRate, incompleteNoAi };
}
