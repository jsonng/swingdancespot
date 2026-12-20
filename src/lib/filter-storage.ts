import { DANCE_STYLES, MUSIC_TYPES } from "../../shared/constants";
import { EMPTY_STATS_FILTERS, type StatsFilters } from "../../shared/stats";
import type { MusicType, SizeTier } from "../../shared/types";
import { DEFAULT_FILTERS, type FilterState } from "./filters";
import type { RegionKey } from "./regions";

/**
 * Remembers durable filter choices in localStorage so they survive closing the browser.
 * Transient things (search text, chosen dates / date modes, map "search this area" bounds,
 * band filter, Near me location) are intentionally never stored.
 */

export const MAIN_FILTERS_KEY = "swingdancespot:filters:v1";
export const STATS_FILTERS_KEY = "swingdancespot:stats-filters:v1";

type StorageLike = Pick<Storage, "getItem" | "setItem" | "removeItem">;

const STYLE_VALUES: readonly string[] = [...DANCE_STYLES, "Charleston"];
const MUSIC_VALUES: readonly string[] = MUSIC_TYPES.map((m) => m.value);
const SIZE_VALUES: readonly string[] = ["large", "medium", "small"];
const REGION_VALUES: readonly string[] = ["all", "austin", "dfw", "houston", "san-antonio", "college"];

function getStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

function readJson(key: string, storage: StorageLike | null): Record<string, unknown> | null {
  try {
    const raw = storage?.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

function writeJson(key: string, value: unknown, storage: StorageLike | null): void {
  try {
    storage?.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable (private mode, quota, disabled) */
  }
}

function removeKey(key: string, storage: StorageLike | null): void {
  try {
    storage?.removeItem(key);
  } catch {
    /* ignore */
  }
}

// ---- validators -----------------------------------------------------------

function stateCode(value: unknown): string | null {
  return typeof value === "string" && /^[A-Za-z]{2}$/.test(value) ? value.toUpperCase() : null;
}

function metroName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, 120) : null;
}

function metroStateValue(value: unknown): string | null {
  if (value === "*") return "*";
  return stateCode(value);
}

function pickList<T extends string>(value: unknown, allowed: readonly string[]): T[] {
  if (!Array.isArray(value)) return [];
  const out: T[] = [];
  for (const item of value) {
    if (typeof item === "string" && allowed.includes(item) && !out.includes(item as T)) out.push(item as T);
  }
  return out;
}

function bool(value: unknown): boolean {
  return value === true;
}

// ---- main app -------------------------------------------------------------

export interface StoredMainFilters {
  styles: string[];
  music: MusicType[];
  sizes: SizeTier[];
  beginner: boolean;
  college: boolean;
  region: RegionKey;
  state: string | null;
  metro: string | null;
  metroState: string | null;
}

export function pickDurableMainFilters(filters: FilterState): StoredMainFilters {
  return {
    styles: [...filters.styles],
    music: [...filters.music],
    sizes: [...filters.sizes],
    beginner: filters.beginner,
    college: filters.college,
    region: filters.region,
    state: filters.state,
    metro: filters.metro,
    metroState: filters.metroState,
  };
}

function sanitizeMain(raw: Record<string, unknown> | null): StoredMainFilters {
  const base = pickDurableMainFilters(DEFAULT_FILTERS);
  if (!raw) return base;
  return {
    styles: pickList<string>(raw.styles, STYLE_VALUES),
    music: pickList<MusicType>(raw.music, MUSIC_VALUES),
    sizes: pickList<SizeTier>(raw.sizes, SIZE_VALUES),
    beginner: bool(raw.beginner),
    college: bool(raw.college),
    region: typeof raw.region === "string" && REGION_VALUES.includes(raw.region) ? (raw.region as RegionKey) : "all",
    state: stateCode(raw.state),
    metro: metroName(raw.metro),
    metroState: metroStateValue(raw.metroState),
  };
}

export function loadMainFilters(storage: StorageLike | null = getStorage()): StoredMainFilters {
  return sanitizeMain(readJson(MAIN_FILTERS_KEY, storage));
}

/** Saves durable preferences; removes the key when everything is back to defaults (e.g. after Clear all). */
export function saveMainFilters(filters: FilterState, storage: StorageLike | null = getStorage()): void {
  const durable = pickDurableMainFilters(filters);
  if (JSON.stringify(durable) === JSON.stringify(pickDurableMainFilters(DEFAULT_FILTERS))) removeKey(MAIN_FILTERS_KEY, storage);
  else writeJson(MAIN_FILTERS_KEY, durable, storage);
}

/** Filter params recognised from the URL (the /stats "Browse venues" links use ?state=&metro=&view=list). */
export function mainUrlFilters(search: string): Partial<FilterState> | null {
  try {
    const params = new URLSearchParams(search);
    const hasState = params.has("state");
    const hasMetro = params.has("metro");
    const hasMetroState = params.has("metroState");
    if (!hasState && !hasMetro && !hasMetroState) return null;
    const out: Partial<FilterState> = {
      state: stateCode(params.get("state")),
      metro: metroName(params.get("metro")),
    };
    if (hasMetroState) out.metroState = metroStateValue(params.get("metroState"));
    return out;
  } catch {
    return null;
  }
}

/**
 * Initial main-app filters: URL filter params win over saved preferences; otherwise saved
 * preferences are merged onto the defaults. Transient fields always start at their defaults.
 */
export function initialMainFilters(search: string, storage: StorageLike | null = getStorage()): FilterState {
  const fromUrl = mainUrlFilters(search);
  if (fromUrl) return { ...DEFAULT_FILTERS, ...fromUrl };
  return { ...DEFAULT_FILTERS, ...loadMainFilters(storage) };
}

// ---- /stats ---------------------------------------------------------------

function sanitizeStats(raw: Record<string, unknown> | null): StatsFilters {
  if (!raw) return { ...EMPTY_STATS_FILTERS };
  const day = raw.day;
  return {
    state: stateCode(raw.state),
    metro: metroName(raw.metro),
    metroState: metroStateValue(raw.metroState),
    styles: pickList<string>(raw.styles, STYLE_VALUES),
    music: pickList<MusicType>(raw.music, MUSIC_VALUES),
    day: typeof day === "number" && Number.isInteger(day) && day >= 0 && day <= 6 ? day : null,
    college: bool(raw.college),
  };
}

export function loadStatsFilters(storage: StorageLike | null = getStorage()): StatsFilters {
  return sanitizeStats(readJson(STATS_FILTERS_KEY, storage));
}

export function saveStatsFilters(filters: StatsFilters, storage: StorageLike | null = getStorage()): void {
  const clean = sanitizeStats(filters as unknown as Record<string, unknown>);
  if (JSON.stringify(clean) === JSON.stringify(EMPTY_STATS_FILTERS)) removeKey(STATS_FILTERS_KEY, storage);
  else writeJson(STATS_FILTERS_KEY, clean, storage);
}

/** Initial /stats filters: URL filter params (if any) win over saved preferences. */
export function initialStatsFilters(search: string, storage: StorageLike | null = getStorage()): StatsFilters {
  try {
    const params = new URLSearchParams(search);
    if (params.has("state") || params.has("metro") || params.has("metroState")) {
      return sanitizeStats({
        state: params.get("state"),
        metro: params.get("metro"),
        metroState: params.get("metroState"),
      });
    }
  } catch {
    /* fall through to storage */
  }
  return loadStatsFilters(storage);
}
