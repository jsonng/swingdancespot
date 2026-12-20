
// SwingDanceSpot hybrid scraper — cost-conscious AI fallback.
// Only meant for the failure/incomplete path (parseQuality "empty" or "partial").
// ESM, Node >= 22, zero dependencies.

export const DEFAULT_MAX_AI_CALLS = 5;
export const AI_INPUT_CHAR_CAP = 5000;
export const AI_TIMEOUT_MS = 30_000;

export const PROVIDERS = [
  { env: "XAI_API_KEY", name: "xai", url: "https://api.x.ai/v1/chat/completions", model: "grok-3-mini", style: "openai" },
  { env: "OPENAI_API_KEY", name: "openai", url: "https://api.openai.com/v1/chat/completions", model: "gpt-4o-mini", style: "openai" },
  { env: "ANTHROPIC_API_KEY", name: "anthropic", url: "https://api.anthropic.com/v1/messages", model: "claude-3-5-haiku-latest", style: "anthropic" },
];

export const NO_KEY_REASON = "No AI API key configured (set XAI_API_KEY, OPENAI_API_KEY, or ANTHROPIC_API_KEY)";

export function detectProvider(env = process.env) {
  for (const p of PROVIDERS) {
    const key = env?.[p.env];
    if (typeof key === "string" && key.trim()) return { ...p, apiKey: key.trim() };
  }
  return null;
}

/** Shared per-run budget. Create once per scrape run and pass to every venue. */
export function createAiBudget(maxAiCalls = DEFAULT_MAX_AI_CALLS) {
  const max = Number.isFinite(Number(maxAiCalls)) ? Math.max(0, Math.floor(Number(maxAiCalls))) : DEFAULT_MAX_AI_CALLS;
  return {
    maxAiCalls: max,
    used: 0,
    get remaining() { return Math.max(0, this.maxAiCalls - this.used); },
  };
}

const FENCE = String.fromCharCode(96, 96, 96);

const SYSTEM_PROMPT = [
  "You extract swing-dance and live-music schedule data from venue web page text.",
  "Return ONLY a JSON object, no markdown, with exactly these keys:",
  '{"recurringSchedule":[{"days":["Thursday"],"startTime":"8:00 PM","endTime":"11:30 PM","description":"..."}],',
  ' "upcomingEvents":[{"title":"...","date":"YYYY-MM-DD","startTime":"8:00 PM","band":"..."}],',
  ' "coverCharge":"... or null","liveMusic":true|false|null,"confidence":0.0-1.0,"notes":"..."}',
  "Use null or [] when unknown. Do not invent events that are not in the text.",
].join("\n");

export function buildPrompt({ venueName, url, text }) {
  return "Venue: " + (venueName || "unknown") + "\nURL: " + (url || "unknown") + "\n\nPAGE TEXT:\n" + text;
}

function extractJson(raw) {
  if (!raw) return null;
  let s = String(raw).trim();
  if (s.startsWith(FENCE)) s = s.slice(3).replace(/^json\s*/i, "");
  if (s.endsWith(FENCE)) s = s.slice(0, -3);
  s = s.trim();
  try { return JSON.parse(s); } catch { /* fall through */ }
  const a = s.indexOf("{"), b = s.lastIndexOf("}");
  if (a >= 0 && b > a) { try { return JSON.parse(s.slice(a, b + 1)); } catch { return null; } }
  return null;
}

function normalizeAiData(data) {
  const d = data && typeof data === "object" ? data : {};
  return {
    recurringSchedule: Array.isArray(d.recurringSchedule) ? d.recurringSchedule : [],
    upcomingEvents: Array.isArray(d.upcomingEvents) ? d.upcomingEvents : [],
    coverCharge: d.coverCharge ?? null,
    liveMusic: typeof d.liveMusic === "boolean" ? d.liveMusic : null,
    confidence: typeof d.confidence === "number" ? d.confidence : null,
    notes: typeof d.notes === "string" ? d.notes : null,
  };
}

async function callProvider(provider, prompt, { fetchImpl = fetch, timeoutMs = AI_TIMEOUT_MS } = {}) {
  let res;
  if (provider.style === "anthropic") {
    res = await fetchImpl(provider.url, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "content-type": "application/json", "x-api-key": provider.apiKey, "anthropic-version": "2023-06-01" },
      body: JSON.stringify({ model: provider.model, max_tokens: 1200, temperature: 0, system: SYSTEM_PROMPT, messages: [{ role: "user", content: prompt }] }),
    });
  } else {
    res = await fetchImpl(provider.url, {
      method: "POST",
      signal: AbortSignal.timeout(timeoutMs),
      headers: { "content-type": "application/json", authorization: "Bearer " + provider.apiKey },
      body: JSON.stringify({
        model: provider.model, temperature: 0, max_tokens: 1200,
        response_format: { type: "json_object" },
        messages: [{ role: "system", content: SYSTEM_PROMPT }, { role: "user", content: prompt }],
      }),
    });
  }
  if (!res.ok) throw new Error("ai_http_" + res.status);
  const json = await res.json();
  if (provider.style === "anthropic") return (json.content || []).map((c) => c.text || "").join("");
  return json.choices?.[0]?.message?.content ?? "";
}

/**
 * Runs the AI fallback for one venue.
 * input: { parseQuality, compactText, venueName, url }
 * options: { budget, maxAiCalls, mockAiExtractor, env, fetchImpl }
 *
 * Guard rails (also enforced by hybridScraper):
 *  - never runs for "complete" or "fetch_error"
 *  - never exceeds the per-run budget
 *  - no API key and no mock -> graceful skip
 */
export async function runAiFallback(input, options = {}) {
  const { parseQuality, venueName, url } = input;
  const text = String(input.compactText || "").slice(0, AI_INPUT_CHAR_CAP);
  const inputChars = text.length;
  const budget = options.budget ?? createAiBudget(options.maxAiCalls ?? DEFAULT_MAX_AI_CALLS);

  if (parseQuality === "complete") return { usedAi: false, status: "skipped_complete", reason: "HTML parse was complete", inputChars };
  if (parseQuality === "fetch_error") return { usedAi: false, status: "skipped_fetch_error", reason: "No HTML to analyze", inputChars };
  if (parseQuality !== "empty" && parseQuality !== "partial") return { usedAi: false, status: "skipped_not_applicable", reason: "Unexpected parseQuality " + parseQuality, inputChars };

  const mock = typeof options.mockAiExtractor === "function" ? options.mockAiExtractor : null;
  const provider = mock ? { name: "mock", model: "mock" } : detectProvider(options.env ?? process.env);
  if (!provider) return { usedAi: false, status: "skipped_no_api_key", reason: NO_KEY_REASON, inputChars };

  if (budget.remaining <= 0) return { usedAi: false, status: "skipped_budget_capped", reason: "AI budget of " + budget.maxAiCalls + " calls exhausted", inputChars };

  budget.used += 1;
  try {
    const prompt = buildPrompt({ venueName, url, text });
    const raw = mock
      ? await mock({ text, venueName, url, parseQuality, systemPrompt: SYSTEM_PROMPT, prompt })
      : await callProvider(provider, prompt, options);
    const parsed = typeof raw === "string" ? extractJson(raw) : raw;
    if (!parsed || typeof parsed !== "object") {
      return { usedAi: true, status: "ai_invalid_response", provider: provider.name, model: provider.model, inputChars, reason: "AI response was not valid JSON" };
    }
    return { usedAi: true, status: "ai_success", provider: provider.name, model: provider.model, inputChars, data: normalizeAiData(parsed) };
  } catch (err) {
    return { usedAi: true, status: "ai_error", provider: provider.name, model: provider.model, inputChars, reason: err?.message || String(err) };
  }
}
