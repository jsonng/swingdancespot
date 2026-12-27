/**
 * 30-day state & city view tracking helpers (display only on /stats).
 * These counts are NOT part of the Scene Vitality Score / ranking formula.
 */
import { slugify } from "./slug";
import { isUsStateCode, normalizeState, stateName } from "./states";

export type ViewTargetType = "state" | "city";

export interface SceneViewCount {
  key: string;
  label: string;
  state: string;
  views: number;
}

export interface SceneViewsResponse {
  windowDays: number;
  since: string;
  states: SceneViewCount[];
  cities: SceneViewCount[];
  totalStateViews: number;
  totalCityViews: number;
}

export const VIEW_WINDOW_DAYS = 30;

const BOT_UA_PATTERN =
  /bot\b|bot\/|bot;|bots?\)|crawler|spider|headless|curl|wget|python|slurp|lighthouse|pagespeed|gptbot|chatgpt|oai-searchbot|claudebot|claude-web|anthropic|bytespider|ccbot|amazonbot|google-extended|perplexity|meta-external|diffbot|omgili|facebookexternalhit|scrapy|httpclient|go-http-client|java\/|libwww|phantomjs|puppeteer|playwright|selenium|prerender|uptime|monitor|pingdom|ahrefs|semrush|mj12|dotbot|petalbot|applebot|duckduck|bingpreview|yandex|baidu/i;

/** True for missing/blank or known bot/crawler/tool User-Agents. */
export function isBotUserAgent(ua: string | null | undefined): boolean {
  if (!ua || !ua.trim()) return true;
  return BOT_UA_PATTERN.test(ua);
}

export function hourBucket(now: Date = new Date()): number {
  return Math.floor(now.getTime() / 3_600_000);
}

export function utcDay(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

/** SHA-256 hex of a daily-salted IP + User-Agent. Raw IP / UA are never stored. */
export async function visitorHash(ip: string, ua: string, now: Date = new Date()): Promise<string> {
  const salt = `swingdancespot-views|${utcDay(now)}`;
  const bytes = new TextEncoder().encode(`${salt}|${ip}|${ua}`);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Normalize a state key (2-letter code or full-name slug) to an uppercase code, or null. */
export function normalizeStateKey(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const v = raw.trim();
  if (!v || v.length > 60) return null;
  if (/^[A-Za-z]{2}$/.test(v)) return isUsStateCode(v.toUpperCase()) ? v.toUpperCase() : null;
  const code = normalizeState(v.replace(/-/g, " "));
  return code ?? null;
}

/** City / metro view key: `${slugify(name)}-${state}`, e.g. "austin-tx", "dallas-fort-worth-tx". */
export function cityViewKey(name: string, stateCode: string): string {
  return `${slugify(name)}-${stateCode.toLowerCase()}`;
}

export function isCityKeyShape(raw: unknown): raw is string {
  return typeof raw === "string" && /^[a-z0-9-]{2,120}-[a-z]{2}$/.test(raw.trim().toLowerCase());
}

export function stateLabel(code: string): string {
  return stateName(code);
}
