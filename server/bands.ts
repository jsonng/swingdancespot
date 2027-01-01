import type { DatabaseSync } from "node:sqlite";
import bandsFile from "./data/texas-swing-bands.json";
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
import type { Band, BandGig, VenueBandSummary } from "../shared/types";

type SeedBand = Omit<Band, "gigs" | "state"> & { state?: string; gigs: BandGig[] };

export const TEXAS_SEED_BANDS = bandsFile as unknown as SeedBand[];
const US_WAVE_BANDS: SeedBand[][] = [wave1File, wave2File, caRegionalFile, txRegionalFile, denverFile, wave4File, ocFile, wave5File, wave6File, wave7File, wave8File, wave9File, oklahomaFile, houstonSweepFile, kentuckyFile, newJerseyFile, southCarolinaFile, wave10WiInIaFile, connecticutFile, alabamaFile, nebraskaFile, kansasFile, idahoFile, arkansasFile, maineFile, westVirginiaFile, rhodeIslandFile].map((f) => (f as unknown as { bands: SeedBand[] }).bands);
/** All seed bands nationwide (Texas first, then US waves), de-duplicated by id. */
const BASE_SEED_BANDS: SeedBand[] = (() => {
  const seen = new Set<string>();
  return [...TEXAS_SEED_BANDS, ...US_WAVE_BANDS.flat()].filter((b) =>
    seen.has(b.id) ? false : (seen.add(b.id), true),
  );
})();

type BandGigUpdate = { bandId: string; gig: BandGig };

/**
 * Appends gig updates from research files (e.g. the Austin Traditional Jazz Society addition)
 * to existing seed bands. Skips a gig that is already listed for the same venue and schedule,
 * and ignores updates for unknown band ids.
 */
function applyBandGigUpdates(bands: SeedBand[], updates: BandGigUpdate[]): SeedBand[] {
  if (updates.length === 0) return bands;
  const result = bands.map((b) => ({ ...b, gigs: [...b.gigs] }));
  const byId = new Map(result.map((b) => [b.id, b]));
  for (const { bandId, gig } of updates) {
    const band = byId.get(bandId);
    if (!band) continue;
    const exists = band.gigs.some(
      (g) => (g.venueId ?? null) === (gig.venueId ?? null) && g.scheduleText === gig.scheduleText,
    );
    if (!exists) band.gigs.push(gig);
  }
  return result;
}

const BAND_GIG_UPDATES: BandGigUpdate[] = [atjsFile].flatMap(
  (f) => (f as unknown as { bandGigUpdates?: BandGigUpdate[] }).bandGigUpdates ?? [],
);

/** All seed bands nationwide (Texas first, then US waves), de-duplicated by id, with research gig updates applied. */
export const SEED_BANDS: SeedBand[] = applyBandGigUpdates(BASE_SEED_BANDS, BAND_GIG_UPDATES);

export const BANDS_SCHEMA = `
  CREATE TABLE IF NOT EXISTS bands (
    id TEXT PRIMARY KEY,
    sort_order INTEGER NOT NULL DEFAULT 0,
    data TEXT NOT NULL,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS band_gigs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    band_id TEXT NOT NULL REFERENCES bands(id) ON DELETE CASCADE,
    venue_id TEXT,
    sort_order INTEGER NOT NULL DEFAULT 0,
    data TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS band_gigs_band ON band_gigs(band_id, sort_order);
  CREATE INDEX IF NOT EXISTS band_gigs_venue ON band_gigs(venue_id);
`;

/** Adds the swing-band tables to existing databases; additive only, so no venue/vote/report data is touched. */
export function migrateBands(db: DatabaseSync): void {
  db.exec(BANDS_SCHEMA);
}

/**
 * Seeds swing bands and their gigs. Missing bands are inserted; seed bands whose
 * record changed are refreshed (and their gigs replaced). Bands not in the seed are left alone.
 */
export function seedBands(db: DatabaseSync, bands: SeedBand[] = SEED_BANDS): void {
  const now = new Date().toISOString();
  const select = db.prepare("SELECT data FROM bands WHERE id = ?");
  const insert = db.prepare("INSERT INTO bands (id, sort_order, data, created_at) VALUES (?, ?, ?, ?)");
  const update = db.prepare("UPDATE bands SET sort_order = ?, data = ? WHERE id = ?");
  const gigsOf = db.prepare("SELECT venue_id, data FROM band_gigs WHERE band_id = ? ORDER BY sort_order ASC, id ASC");
  const clearGigs = db.prepare("DELETE FROM band_gigs WHERE band_id = ?");
  const insertGig = db.prepare("INSERT INTO band_gigs (band_id, venue_id, sort_order, data) VALUES (?, ?, ?, ?)");
  db.exec("BEGIN");
  try {
    bands.forEach((band, index) => {
      const { gigs, ...meta } = band;
      const data = JSON.stringify(meta);
      const row = select.get(band.id) as { data: string } | undefined;
      if (!row) insert.run(band.id, index, data, now);
      else if (row.data !== data) update.run(index, data, band.id);
      const existing = (gigsOf.all(band.id) as { data: string }[]).map((g) => g.data);
      const next = gigs.map((g) => JSON.stringify(g));
      if (existing.length !== next.length || existing.some((g, i) => g !== next[i])) {
        clearGigs.run(band.id);
        gigs.forEach((gig, i) => insertGig.run(band.id, gig.venueId ?? null, i, JSON.stringify(gig)));
      }
    });
    db.exec("COMMIT");
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}

function normalize(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "");
}

/** Metro aliases so "DFW", "Dallas-Fort Worth", "Dallas" and "Fort Worth" all match. */
function metroKey(value: string): string {
  const v = normalize(value).trim();
  if (/^(dfw|dallas|fort worth|dallas[- ]fort worth|dallas\/fort worth)$/.test(v)) return "dfw";
  if (/^(san antonio|sa)$/.test(v)) return "san antonio";
  return v;
}

export interface BandQuery {
  q?: string | null;
  metro?: string | null;
  style?: string | null;
  state?: string | null;
}

export function createBandStore(db: DatabaseSync) {
  const allBands = db.prepare("SELECT id, data, state FROM bands ORDER BY sort_order ASC, rowid ASC");
  const oneBand = db.prepare("SELECT id, data, state FROM bands WHERE id = ?");
  const gigsOf = db.prepare("SELECT data FROM band_gigs WHERE band_id = ? ORDER BY sort_order ASC, id ASC");
  const linkedGigs = db.prepare(
    `SELECT g.band_id, g.venue_id, g.data, b.data AS band_data
     FROM band_gigs g JOIN bands b ON b.id = g.band_id
     WHERE g.venue_id IS NOT NULL
     ORDER BY b.sort_order ASC, g.sort_order ASC, g.id ASC`,
  );

  function loadBand(row: { id: string; data: string; state?: string | null }): Band {
    const meta = JSON.parse(row.data) as Omit<Band, "gigs">;
    const gigs = (gigsOf.all(row.id) as { data: string }[]).map((g) => JSON.parse(g.data) as BandGig);
    return { ...meta, state: (row.state || meta.state || "TX").toUpperCase(), gigs };
  }

  function getBand(id: string): Band | null {
    const row = oneBand.get(id) as { id: string; data: string; state?: string | null } | undefined;
    return row ? loadBand(row) : null;
  }

  function listBands(query: BandQuery = {}): Band[] {
    let bands = (allBands.all() as { id: string; data: string; state?: string | null }[]).map(loadBand);
    if (query.state) {
      const state = query.state.trim().toUpperCase();
      bands = bands.filter((b) => b.state === state);
    }
    if (query.metro) {
      const key = metroKey(query.metro);
      bands = bands.filter((b) => metroKey(b.metro) === key || metroKey(b.city) === key);
    }
    if (query.style) {
      const style = normalize(query.style);
      bands = bands.filter(
        (b) => b.styles.some((s) => normalize(s) === style) || normalize(b.subgenre).includes(style),
      );
    }
    if (query.q) {
      const terms = normalize(query.q).split(/\s+/).filter(Boolean);
      bands = bands.filter((b) => {
        const text = normalize(
          [b.name, b.city, b.metro, b.subgenre, b.bio ?? "", b.styles.join(" "), b.members.join(" "),
            b.gigs.map((g) => `${g.venueName} ${g.city}`).join(" ")].join(" | "),
        );
        return terms.every((t) => text.includes(t));
      });
    }
    return bands;
  }

  /** venueId -> bands that have a gig there (one entry per band, schedules joined). */
  function bandsByVenue(): Map<string, VenueBandSummary[]> {
    const map = new Map<string, VenueBandSummary[]>();
    const rows = linkedGigs.all() as { band_id: string; venue_id: string; data: string; band_data: string }[];
    for (const row of rows) {
      const originalGig = JSON.parse(row.data) as BandGig;
      const gig = originalGig.specialEventId ? { ...originalGig, scheduleText: "See special event at " + originalGig.venueName } : originalGig;
      const meta = JSON.parse(row.band_data) as Omit<Band, "gigs">;
      const list = map.get(row.venue_id) ?? [];
      const existing = list.find((b) => b.id === row.band_id);
      if (existing) {
        if (!existing.scheduleText.includes(gig.scheduleText)) existing.scheduleText += `; ${gig.scheduleText}`;
      } else {
        list.push({ id: meta.id, name: meta.name, scheduleText: gig.scheduleText, subgenre: meta.subgenre });
      }
      map.set(row.venue_id, list);
    }
    return map;
  }

  return { listBands, getBand, bandsByVenue };
}

export type BandStore = ReturnType<typeof createBandStore>;
