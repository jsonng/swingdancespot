/**
 * 30-day state & city view tracking on Cloudflare D1 (also works on the SQLite-backed
 * D1 adapter used in tests). Display only on /stats — never used by scene ranking.
 */
import type { D1Database } from "@cloudflare/workers-types";
import {
  cityViewKey,
  hourBucket,
  isBotUserAgent,
  isCityKeyShape,
  normalizeStateKey,
  stateLabel,
  utcDay,
  VIEW_WINDOW_DAYS,
  visitorHash,
  type SceneViewsResponse,
  type ViewTargetType,
} from "../shared/scene-views";

const SCENE_VIEWS_SCHEMA = [
  `CREATE TABLE IF NOT EXISTS scene_view_hits (
  visitor_hash TEXT NOT NULL,
  target_type TEXT NOT NULL CHECK (target_type IN ('state', 'city')),
  target_key TEXT NOT NULL,
  hour_bucket INTEGER NOT NULL,
  viewed_on TEXT NOT NULL,
  PRIMARY KEY (visitor_hash, target_type, target_key, hour_bucket)
)`,
  `CREATE INDEX IF NOT EXISTS idx_scene_view_hits_day ON scene_view_hits (viewed_on, target_type, target_key)`,
];

const ensured = new WeakSet<object>();

/** Create the tracking table if the migration hasn't been applied yet (once per isolate). */
export async function ensureSceneViewsTable(db: D1Database): Promise<void> {
  if (ensured.has(db as object)) return;
  for (const sql of SCENE_VIEWS_SCHEMA) await db.prepare(sql).run();
  ensured.add(db as object);
}

interface KnownTargets {
  loadedAt: number;
  states: Set<string>;
  cities: Map<string, { label: string; state: string }>;
}

let knownCache: KnownTargets | null = null;
const KNOWN_TTL_MS = 10 * 60_000;

/** Known states (with approved venues) and city/metro keys, cached per isolate for 10 minutes. */
async function knownTargets(db: D1Database): Promise<KnownTargets> {
  if (knownCache && Date.now() - knownCache.loadedAt < KNOWN_TTL_MS) return knownCache;
  const res = await db
    .prepare(
      `SELECT DISTINCT
         UPPER(COALESCE(NULLIF(TRIM(json_extract(data, '$.state')), ''), state, 'TX')) AS state,
         TRIM(json_extract(data, '$.city')) AS city,
         TRIM(json_extract(data, '$.metro')) AS metro
       FROM venues
       WHERE moderation_status = 'approved'`,
    )
    .all<{ state: string; city: string | null; metro: string | null }>();
  const states = new Set<string>();
  const cities = new Map<string, { label: string; state: string }>();
  for (const row of res.results) {
    const code = (row.state || "TX").toUpperCase();
    states.add(code);
    if (row.city) cities.set(cityViewKey(row.city, code), { label: `${row.city}, ${code}`, state: code });
  }
  // Metro keys (main-map City / Metro filter) — don't override a real city with the same key.
  for (const row of res.results) {
    const code = (row.state || "TX").toUpperCase();
    if (!row.metro) continue;
    const key = cityViewKey(row.metro, code);
    if (!cities.has(key)) cities.set(key, { label: `${row.metro}, ${code}`, state: code });
  }
  knownCache = { loadedAt: Date.now(), states, cities };
  return knownCache;
}

/** Validate and canonicalize a beacon/SSR target key against known states and cities. */
export async function resolveViewTarget(
  db: D1Database,
  type: unknown,
  key: unknown,
): Promise<{ type: ViewTargetType; key: string } | null> {
  if (type !== "state" && type !== "city") return null;
  const known = await knownTargets(db);
  if (type === "state") {
    const code = normalizeStateKey(key);
    return code && known.states.has(code) ? { type, key: code } : null;
  }
  if (!isCityKeyShape(key)) return null;
  const k = key.trim().toLowerCase();
  return known.cities.has(k) ? { type, key: k } : null;
}

export interface ViewRequestInfo {
  userAgent: string | null;
  ip: string;
  now?: Date;
}

/**
 * Record one view. Returns true when a new row was inserted.
 * Skips bots; dedupes to 1 hit per visitor per target per hour.
 */
export async function recordSceneView(
  db: D1Database,
  target: { type: ViewTargetType; key: string },
  info: ViewRequestInfo,
): Promise<boolean> {
  if (isBotUserAgent(info.userAgent)) return false;
  const now = info.now ?? new Date();
  await ensureSceneViewsTable(db);
  const hash = await visitorHash(info.ip || "unknown", info.userAgent ?? "", now);
  const result = await db
    .prepare(
      `INSERT OR IGNORE INTO scene_view_hits (visitor_hash, target_type, target_key, hour_bucket, viewed_on)
       VALUES (?, ?, ?, ?, ?)`,
    )
    .bind(hash, target.type, target.key, hourBucket(now), utcDay(now))
    .run();
  // Opportunistic pruning of hits older than 40 days (~2% of writes) keeps the table small.
  if (Math.random() < 0.02) {
    try {
      await db.prepare("DELETE FROM scene_view_hits WHERE viewed_on < date('now', '-40 days')").run();
    } catch {
      // pruning is best-effort
    }
  }
  return Number(result.meta?.changes ?? 0) > 0;
}

/** Rolling 30-day state & city view counts. */
export async function getSceneViews(db: D1Database, now: Date = new Date()): Promise<SceneViewsResponse> {
  await ensureSceneViewsTable(db);
  const since = utcDay(new Date(now.getTime() - (VIEW_WINDOW_DAYS - 1) * 86_400_000));
  const res = await db
    .prepare(
      `SELECT target_type, target_key, COUNT(*) AS views
       FROM scene_view_hits
       WHERE viewed_on >= ?
       GROUP BY target_type, target_key
       ORDER BY views DESC, target_key ASC`,
    )
    .bind(since)
    .all<{ target_type: ViewTargetType; target_key: string; views: number }>();
  let known: KnownTargets | null = null;
  try {
    known = await knownTargets(db);
  } catch {
    known = null;
  }
  const states: SceneViewsResponse["states"] = [];
  const cities: SceneViewsResponse["cities"] = [];
  for (const row of res.results) {
    const views = Number(row.views);
    if (row.target_type === "state") {
      states.push({ key: row.target_key, label: stateLabel(row.target_key), state: row.target_key, views });
    } else {
      const meta = known?.cities.get(row.target_key);
      const m = row.target_key.match(/^(.*)-([a-z]{2})$/);
      const fallback = m
        ? `${m[1].split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ")}, ${m[2].toUpperCase()}`
        : row.target_key;
      cities.push({
        key: row.target_key,
        label: meta?.label ?? fallback,
        state: meta?.state ?? (m ? m[2].toUpperCase() : ""),
        views,
      });
    }
  }
  return {
    windowDays: VIEW_WINDOW_DAYS,
    since,
    states,
    cities,
    totalStateViews: states.reduce((a, s) => a + s.views, 0),
    totalCityViews: cities.reduce((a, c) => a + c.views, 0),
  };
}
