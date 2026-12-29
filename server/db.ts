import fs from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import seedFile from "./data/texas-swing-venues.json";
import wave1File from "./data/us-wave1-research.json";
import wave2File from "./data/us-wave2-research.json";
import caRegionalFile from "./data/california-regional-research.json";
import txRegionalFile from "./data/texas-regional-research.json";
import denverFile from "./data/us-denver-research.json";
import wave4File from "./data/us-wave4-research.json";
import ocFile from "./data/california-oc-research.json";
import wave5File from "./data/us-wave5-research.json";
import wave6File from "./data/us-wave6-research.json";
import wave7File from "./data/us-wave7-research.json";
import wave8File from "./data/us-wave8-research.json";
import wave9File from "./data/us-wave9-research.json";
import oklahomaFile from "./data/us-oklahoma-research.json";
import houstonSweepFile from "./data/houston-sweep-research.json";
import kentuckyFile from "./data/us-kentucky-research.json";
import atjsFile from "./data/austin-atjs-research.json";
import newJerseyFile from "./data/us-new-jersey-research.json";
import southCarolinaFile from "./data/us-south-carolina-research.json";
import wave10WiInIaFile from "./data/us-wave10-wi-in-ia-research.json";
import connecticutFile from "./data/us-connecticut-research.json";
import alabamaFile from "./data/us-alabama-research.json";
import nebraskaFile from "./data/us-nebraska-research.json";
import kansasFile from "./data/us-kansas-research.json";
import idahoFile from "./data/us-idaho-research.json";
import arkansasFile from "./data/us-arkansas-research.json";
import maineFile from "./data/us-maine-research.json";
import westVirginiaFile from "./data/us-west-virginia-research.json";
import rhodeIslandFile from "./data/us-rhode-island-research.json";
import nye2026EventsFile from "./data/special-events-nye-2026.json";
import type { SpecialEvent, VenueRecord } from "../shared/types";
import { migrateBands, seedBands } from "./bands";

export const TEXAS_SEED_VENUES = (seedFile as unknown as { venues: VenueRecord[] }).venues;
/**
 * US research waves: Wave 1 (NYC, LA, Chicago, New Orleans), Wave 2 (SF Bay Area, Seattle),
 * plus regional expansions (California regional, Texas regional, Denver / Front Range),
 * and Wave 4 (Boston, Washington DC metro, Atlanta, Portland),
 * and Wave 5 statewide (Florida, North Carolina, Minnesota, Tennessee),
 * and Wave 6 statewide (Arizona, Utah, Nevada, New Mexico),
 * and Wave 7 statewide (Pennsylvania, Michigan, Ohio, Missouri),
 * and Wave 8 statewide upgrades (New York, Illinois, Washington, Colorado),
 * and Wave 9 statewide upgrades (Virginia, Maryland, Georgia, Oregon, Massachusetts, Louisiana),
 * and Oklahoma statewide,
 * and Greater Houston sweep,
 * and Kentucky statewide,
 * and the Austin Traditional Jazz Society addition,
 * and New Jersey and South Carolina statewide,
 * and Wisconsin, Indiana, and Iowa statewide (Wave 10),
 * and Connecticut, Alabama, and Nebraska statewide,
 * and Kansas statewide,
 * and Idaho statewide,
 * and Arkansas and Maine statewide,
 * and West Virginia and Rhode Island statewide.
 */
export const US_WAVE_VENUES: VenueRecord[][] = [wave1File, wave2File, caRegionalFile, txRegionalFile, denverFile, wave4File, ocFile, wave5File, wave6File, wave7File, wave8File, wave9File, oklahomaFile, houstonSweepFile, kentuckyFile, atjsFile, newJerseyFile, southCarolinaFile, wave10WiInIaFile, connecticutFile, alabamaFile, nebraskaFile, kansasFile, idahoFile, arkansasFile, maineFile, westVirginiaFile, rhodeIslandFile].map(
  (f) => (f as unknown as { venues: VenueRecord[] }).venues,
);
/** All seed venues nationwide (Texas first, then US waves), de-duplicated by id. */
export const SEED_VENUES: VenueRecord[] = dedupeById([...TEXAS_SEED_VENUES, ...US_WAVE_VENUES.flat()]);

function loadSpecialEventFiles(): SpecialEvent[] {
  const bundled = ((nye2026EventsFile as unknown as { events?: SpecialEvent[] }).events ?? []);
  const discovered: SpecialEvent[] = [];
  const localBackfill: SpecialEvent[] = [];
  const candidateDirs = [
    path.resolve(import.meta.dirname, "data"),
    path.resolve(process.cwd(), "server", "data"),
  ];
  for (const dir of candidateDirs) {
    if (!fs.existsSync(dir)) continue;
    const files = fs.readdirSync(dir).filter((f) => /^special-events-.*\.json$/.test(f)).sort();
    for (const file of files) {
      try {
        const raw = JSON.parse(fs.readFileSync(path.join(dir, file), "utf8")) as { events?: SpecialEvent[] };
        if (Array.isArray(raw.events)) {
          // Local backfill files are source copies; curated event files take precedence.
          if (/^special-events-.*-backfill-[0-9]{4}[.]json$/.test(file)) localBackfill.push(...raw.events);
          else discovered.push(...raw.events);
        }
      } catch {
        // Ignore unreadable files; bundled import remains intact.
      }
    }
    if (discovered.length > 0 || localBackfill.length > 0) break;
  }
  return dedupeById([...discovered, ...bundled, ...localBackfill]);
}

export const SEED_SPECIAL_EVENTS: SpecialEvent[] = loadSpecialEventFiles();

function dedupeById<T extends { id: string }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((item) => (seen.has(item.id) ? false : (seen.add(item.id), true)));
}

const SCHEMA = `
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;

  CREATE TABLE IF NOT EXISTS venues (
    id TEXT PRIMARY KEY,
    origin TEXT NOT NULL CHECK (origin IN ('seed', 'community')),
    data TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS confirmations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    client_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS confirmations_venue ON confirmations(venue_id, created_at);

  CREATE TABLE IF NOT EXISTS tag_votes (
    venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('crowd', 'floor')),
    value TEXT NOT NULL,
    client_id TEXT NOT NULL,
    created_at TEXT NOT NULL,
    PRIMARY KEY (venue_id, kind, client_id)
  );

  CREATE TABLE IF NOT EXISTS reports (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    venue_id TEXT NOT NULL REFERENCES venues(id) ON DELETE CASCADE,
    kind TEXT NOT NULL,
    details TEXT NOT NULL,
    field TEXT,
    effective_date TEXT,
    reporter_name TEXT,
    client_id TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS reports_venue ON reports(venue_id, created_at);

  CREATE TABLE IF NOT EXISTS contact_messages (
    id TEXT PRIMARY KEY,
    name TEXT NOT NULL,
    email TEXT NOT NULL,
    topic TEXT NOT NULL DEFAULT 'general',
    message TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'unread' CHECK (status IN ('unread', 'read', 'resolved')),
    created_at TEXT NOT NULL,
    read_at TEXT
  );
  CREATE INDEX IF NOT EXISTS contact_messages_status ON contact_messages(status, created_at);

  CREATE TABLE IF NOT EXISTS special_events (
    id TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    date TEXT NOT NULL,
    end_date TEXT,
    state TEXT NOT NULL,
    venue_id TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_special_events_date ON special_events(date);
  CREATE INDEX IF NOT EXISTS idx_special_events_state_date ON special_events(state, date);
  CREATE INDEX IF NOT EXISTS idx_special_events_venue ON special_events(venue_id);
`;

export function openDatabase(file: string): DatabaseSync {
  if (file !== ":memory:") fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(SCHEMA);
  migrateModeration(db);
  seedVenues(db);
  migrateBands(db);
  seedBands(db);
  migrateStates(db);
  seedSpecialEvents(db);
  return db;
}

/**
 * Adds moderation columns to databases created before the review queue existed.
 * Existing rows (all previously public) default to 'approved', so no data is lost.
 */
export function migrateModeration(db: DatabaseSync): void {
  const columns = new Set(
    (db.prepare("PRAGMA table_info(venues)").all() as { name: string }[]).map((c) => c.name),
  );
  if (!columns.has("moderation_status")) {
    db.exec(
      "ALTER TABLE venues ADD COLUMN moderation_status TEXT NOT NULL DEFAULT 'approved' " +
        "CHECK (moderation_status IN ('approved', 'pending', 'rejected'))",
    );
  }
  if (!columns.has("reviewed_at")) db.exec("ALTER TABLE venues ADD COLUMN reviewed_at TEXT");
  if (!columns.has("review_note")) db.exec("ALTER TABLE venues ADD COLUMN review_note TEXT");
  db.exec("CREATE INDEX IF NOT EXISTS venues_moderation ON venues(moderation_status)");
}

/**
 * Seed venues are stored as the exact JSON objects from the dataset. Re-running
 * refreshes rows whose source record changed and never touches community rows.
 */
export function seedVenues(db: DatabaseSync, venues: VenueRecord[] = SEED_VENUES): void {
  const now = new Date().toISOString();
  const select = db.prepare("SELECT origin, data FROM venues WHERE id = ?");
  const insert = db.prepare("INSERT INTO venues (id, origin, data, created_at) VALUES (?, 'seed', ?, ?)");
  const update = db.prepare("UPDATE venues SET data = ? WHERE id = ? AND origin = 'seed'");
  db.exec("BEGIN");
  try {
    for (const venue of venues) {
      const data = JSON.stringify(venue);
      const row = select.get(venue.id) as { origin: string; data: string } | undefined;
      if (!row) insert.run(venue.id, data, now);
      else if (row.origin === "seed" && row.data !== data) update.run(data, venue.id);
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

/**
 * Nationwide upgrade: adds a `state` column (2-letter US code) to venues and bands.
 * Existing rows are Texas, so they are backfilled to 'TX'. Venue state is kept in sync
 * with the JSON record; band seed data has no state, so bands default to 'TX'.
 */
export function migrateStates(db: DatabaseSync): void {
  const cols = (table: string) =>
    new Set((db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name));
  if (!cols("venues").has("state")) {
    db.exec("ALTER TABLE venues ADD COLUMN state TEXT NOT NULL DEFAULT 'TX'");
  }
  if (!cols("bands").has("state")) {
    db.exec("ALTER TABLE bands ADD COLUMN state TEXT NOT NULL DEFAULT 'TX'");
  }
  db.exec(
    "UPDATE venues SET state = UPPER(COALESCE(NULLIF(json_extract(data, '$.state'), ''), 'TX')) " +
      "WHERE state IS NULL OR state = '' OR state <> UPPER(COALESCE(NULLIF(json_extract(data, '$.state'), ''), 'TX'))",
  );
  // Keep band state in sync with the seed/record JSON (bands without a state are Texas).
  db.exec(
    "UPDATE bands SET state = UPPER(COALESCE(NULLIF(json_extract(data, '$.state'), ''), 'TX')) " +
      "WHERE state IS NULL OR state = '' OR state <> UPPER(COALESCE(NULLIF(json_extract(data, '$.state'), ''), 'TX'))",
  );
  db.exec("CREATE INDEX IF NOT EXISTS venues_state ON venues(state)");
  db.exec("CREATE INDEX IF NOT EXISTS bands_state ON bands(state)");
}

/**
 * Seeds standalone special events (holiday dances, festivals, exchanges) from
 * server/data/special-events-*.json, keeping existing rows refreshed on change.
 */
export function seedSpecialEvents(db: DatabaseSync, events: SpecialEvent[] = SEED_SPECIAL_EVENTS): void {
  const upsert = db.prepare(
    "INSERT OR REPLACE INTO special_events (id, data, date, end_date, state, venue_id) VALUES (?, ?, ?, ?, ?, ?)",
  );
  db.exec("BEGIN");
  try {
    for (const event of events) {
      upsert.run(
        event.id,
        JSON.stringify(event),
        event.date,
        event.endDate ?? null,
        (event.state || "TX").toUpperCase(),
        event.venueId ?? null,
      );
    }
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
