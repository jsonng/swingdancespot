import type { D1Database } from "@cloudflare/workers-types";
/**
 * Async Cloudflare D1 data access layer for SwingDanceSpot.
 * Mirrors server/store.ts, server/bands.ts, and server/contact.ts with identical
 * response shapes and semantics, using Web Crypto instead of Node builtins.
 */
import { findCity, resolveLocation } from "../shared/cities";
import { buildScheduleSummary, centralNow, formatHHMM } from "../shared/schedule";
import { isInUSA, stateName } from "../shared/states";
import type {
  AdminReport,
  AdminSubmission,
  Band,
  BandGig,
  CommunityInfo,
  CommunityReport,
  ModerationStatus,
  RegionsResponse,
  ReportKind,
  SpecialEvent,
  SubmissionFilter,
  TagKind,
  Venue,
  VenueBandSummary,
  VenueRecord,
} from "../shared/types";
import { parseYouTubeId } from "../shared/youtube";
import type { ReportPayload, SubmitPayload } from "../server/validation";

export const CONTACT_TOPICS = ["general", "venue_band_tip", "partnership", "bug"] as const;
export type ContactTopic = (typeof CONTACT_TOPICS)[number];
export const CONTACT_STATUSES = ["unread", "read", "resolved"] as const;
export type ContactStatus = (typeof CONTACT_STATUSES)[number];

export interface ContactMessage {
  id: string;
  name: string;
  email: string;
  topic: ContactTopic;
  message: string;
  status: ContactStatus;
  createdAt: string;
  readAt: string | null;
}

export interface ContactCounts {
  unread: number;
  read: number;
  resolved: number;
  total: number;
}

export interface BandQuery {
  q?: string | null;
  metro?: string | null;
  style?: string | null;
  state?: string | null;
}

export class NotFoundError extends Error {}
export class LocationError extends Error {}

const CONFIRM_COOLDOWN_MS = 20 * 60 * 60 * 1000;
const REPORTS_PER_VENUE = 12;
const ADMIN_REPORTS_LIMIT = 100;
const VENUE_COLUMNS = "id, origin, data, created_at, moderation_status, reviewed_at, review_note, state";
const CONTACT_COLUMNS = "id, name, email, topic, message, status, created_at, read_at";

interface VenueRow {
  id: string;
  origin: "seed" | "community";
  data: string;
  created_at: string;
  moderation_status: ModerationStatus;
  reviewed_at: string | null;
  review_note: string | null;
  state: string | null;
}

interface ContactRow {
  id: string;
  name: string;
  email: string;
  topic: ContactTopic;
  message: string;
  status: ContactStatus;
  created_at: string;
  read_at: string | null;
}

interface BandRow {
  id: string;
  data: string;
  state: string | null;
}

function emptyCommunity(): CommunityInfo {
  return {
    confirmCount: 0,
    lastConfirmedAt: null,
    crowdVotes: {},
    floorVotes: {},
    reports: [],
    mine: { confirmedAt: null, crowdVote: null, floorVote: null },
  };
}

function slugify(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

function randomHex(bytes: number): string {
  const arr = new Uint8Array(bytes);
  crypto.getRandomValues(arr);
  return Array.from(arr, (b) => b.toString(16).padStart(2, "0")).join("");
}

function timeRange(start?: string | null, end?: string | null): string | null {
  const s = start ? formatHHMM(start) : null;
  if (!s) return null;
  const e = end ? formatHHMM(end) : null;
  return e ? `${s} – ${e}` : s;
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[’']/g, "");
}

function metroKey(value: string): string {
  const v = normalizeText(value).trim();
  if (/^(dfw|dallas|fort worth|dallas[- ]fort worth|dallas\/fort worth)$/.test(v)) return "dfw";
  if (/^(san antonio|sa)$/.test(v)) return "san antonio";
  return v;
}

function toReport(row: Record<string, unknown>): CommunityReport {
  return {
    id: Number(row.id),
    kind: row.kind as ReportKind,
    details: String(row.details),
    field: (row.field as string | null) ?? null,
    effectiveDate: (row.effective_date as string | null) ?? null,
    reporterName: (row.reporter_name as string | null) ?? null,
    createdAt: String(row.created_at),
  };
}

function toVenue(row: VenueRow, community: CommunityInfo): Venue {
  const record = JSON.parse(row.data) as VenueRecord;
  const state = (record.state || row.state || "TX").toUpperCase();
  return {
    ...record,
    state,
    origin: row.origin,
    submittedAt: row.origin === "community" ? row.created_at : null,
    community,
  };
}

function toContactMessage(row: ContactRow): ContactMessage {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    topic: row.topic,
    message: row.message,
    status: row.status,
    createdAt: row.created_at,
    readAt: row.read_at,
  };
}


export interface SpecialEventQuery {
  state?: string | null;
  tag?: string | null;
  includePast?: boolean;
}

export async function listSpecialEvents(
  db: D1Database,
  query: SpecialEventQuery = {},
): Promise<SpecialEvent[]> {
  const clauses: string[] = [];
  const params: string[] = [];
  if (!query.includePast) {
    clauses.push("COALESCE(end_date, date) >= date('now', '-1 day')");
  }
  if (query.state && query.state.trim()) {
    clauses.push("state = ?");
    params.push(query.state.trim().toUpperCase());
  }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  const stmt = db.prepare(`SELECT data FROM special_events ${where} ORDER BY date ASC, state ASC, id ASC`);
  const res = params.length ? await stmt.bind(...params).all<{ data: string }>() : await stmt.all<{ data: string }>();
  let events = res.results.map((r) => JSON.parse(r.data) as SpecialEvent);
  if (query.tag && query.tag.trim()) {
    const needle = query.tag.trim().toLowerCase();
    events = events.filter((e) => Array.isArray(e.tags) && e.tags.some((t) => t.toLowerCase() === needle));
  }
  events.sort(
    (a, b) =>
      a.date.localeCompare(b.date) ||
      (a.state || "").localeCompare(b.state || "") ||
      (a.city || "").localeCompare(b.city || "") ||
      a.title.localeCompare(b.title),
  );
  return events;
}

export function createD1Store(db: D1Database) {
  async function communityFor(venueId: string, clientId: string | null): Promise<CommunityInfo> {
    const info = emptyCommunity();
    const [stats, talliesRes, reportsRes, mineConfirm, mineTagsRes] = await Promise.all([
      db
        .prepare("SELECT COUNT(*) AS n, MAX(created_at) AS last FROM confirmations WHERE venue_id = ?")
        .bind(venueId)
        .first<{ n: number; last: string | null }>(),
      db
        .prepare("SELECT kind, value, COUNT(*) AS n FROM tag_votes WHERE venue_id = ? GROUP BY kind, value")
        .bind(venueId)
        .all<{ kind: TagKind; value: string; n: number }>(),
      db
        .prepare(
          "SELECT id, venue_id, kind, details, field, effective_date, reporter_name, created_at FROM reports WHERE venue_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
        )
        .bind(venueId, REPORTS_PER_VENUE)
        .all<Record<string, unknown>>(),
      clientId
        ? db
            .prepare("SELECT MAX(created_at) AS last FROM confirmations WHERE client_id = ? AND venue_id = ?")
            .bind(clientId, venueId)
            .first<{ last: string | null }>()
        : Promise.resolve(null),
      clientId
        ? db
            .prepare("SELECT kind, value FROM tag_votes WHERE client_id = ? AND venue_id = ?")
            .bind(clientId, venueId)
            .all<{ kind: TagKind; value: string }>()
        : Promise.resolve(null),
    ]);

    info.confirmCount = Number(stats?.n ?? 0);
    info.lastConfirmedAt = stats?.last ?? null;
    for (const row of talliesRes.results) {
      (row.kind === "crowd" ? info.crowdVotes : info.floorVotes)[row.value] = Number(row.n);
    }
    info.reports = reportsRes.results.map(toReport);
    if (clientId) {
      info.mine.confirmedAt = mineConfirm?.last ?? null;
      for (const row of mineTagsRes?.results ?? []) {
        if (row.kind === "crowd") info.mine.crowdVote = row.value;
        else info.mine.floorVote = row.value;
      }
    }
    return info;
  }

  async function requireVenue(venueId: string): Promise<void> {
    const row = await db
      .prepare("SELECT 1 AS ok FROM venues WHERE id = ? AND moderation_status = 'approved'")
      .bind(venueId)
      .first<{ ok: number }>();
    if (!row) throw new NotFoundError(`No venue with id ${venueId}`);
  }

  async function getVenue(venueId: string, clientId: string | null): Promise<Venue> {
    const row = await db
      .prepare(`SELECT ${VENUE_COLUMNS} FROM venues WHERE id = ? AND moderation_status = 'approved'`)
      .bind(venueId)
      .first<VenueRow>();
    if (!row) throw new NotFoundError(`No venue with id ${venueId}`);
    return toVenue(row, await communityFor(venueId, clientId));
  }

  /** Approved venues outside the given state that are referenced by its bands' gigs. */
  async function listCrossStateGigVenues(state: string, bands: Array<{ gigs: Array<{ venueId: string | null }> }>, known: Venue[]): Promise<Venue[]> {
    const knownIds = new Set(known.map((v) => v.id));
    const ids = [...new Set(bands.flatMap((b) => b.gigs.map((g) => g.venueId)).filter((id): id is string => !!id && !knownIds.has(id)))];
    if (ids.length === 0) return [];
    const res = await db
      .prepare(
        "SELECT " + VENUE_COLUMNS + " FROM venues WHERE moderation_status = 'approved' AND state <> ? AND id IN (SELECT value FROM json_each(?))",
      )
      .bind(state.trim().toUpperCase(), JSON.stringify(ids))
      .all<VenueRow>();
    return res.results.map((row) => toVenue(row, emptyCommunity()));
  }

  /** Band names and links, for matching performers in special-event structured data. */
  async function listPerformerBands(): Promise<Band[]> {
    const res = await db.prepare("SELECT data FROM bands ORDER BY sort_order ASC, rowid ASC").all<{ data: string }>();
    const bands = res.results.map((row) => ({ ...(JSON.parse(row.data) as Band), gigs: [] as BandGig[] }));
    const linked = await db.prepare("SELECT band_id, data FROM band_gigs WHERE json_extract(data, '$.specialEventId') IS NOT NULL ORDER BY sort_order ASC, id ASC").all<{ band_id: string; data: string }>();
    const byId = new Map(bands.map((b) => [b.id, b]));
    for (const row of linked.results) byId.get(row.band_id)?.gigs.push(JSON.parse(row.data) as BandGig);
    return bands;
  }

  async function listVenuesByStateLight(state: string): Promise<Venue[]> {
    const code = state.trim().toUpperCase();
    const res = await db
      .prepare(
        `SELECT ${VENUE_COLUMNS} FROM venues WHERE moderation_status = 'approved' AND state = ? ORDER BY origin DESC, rowid ASC`,
      )
      .bind(code)
      .all<VenueRow>();
    return res.results.map((row) => toVenue(row, emptyCommunity()));
  }

  async function listVenues(clientId: string | null, state?: string | null): Promise<Venue[]> {
    const stateCode = state ? state.trim().toUpperCase() : null;
    const [venuesRes, confirmsRes, tagsRes, reportsRes, myConfirmsRes, myTagsRes] = await Promise.all([
      stateCode
        ? db
            .prepare(
              `SELECT ${VENUE_COLUMNS} FROM venues WHERE moderation_status = 'approved' AND state = ? ORDER BY origin DESC, rowid ASC`,
            )
            .bind(stateCode)
            .all<VenueRow>()
        : db
            .prepare(`SELECT ${VENUE_COLUMNS} FROM venues WHERE moderation_status = 'approved' ORDER BY origin DESC, rowid ASC`)
            .all<VenueRow>(),
      stateCode
        ? db
            .prepare(
              "SELECT c.venue_id, COUNT(*) AS n, MAX(c.created_at) AS last FROM confirmations c JOIN venues v ON v.id = c.venue_id WHERE v.moderation_status = 'approved' AND v.state = ? GROUP BY c.venue_id",
            )
            .bind(stateCode)
            .all<{ venue_id: string; n: number; last: string }>()
        : db
            .prepare("SELECT venue_id, COUNT(*) AS n, MAX(created_at) AS last FROM confirmations GROUP BY venue_id")
            .all<{ venue_id: string; n: number; last: string }>(),
      stateCode
        ? db
            .prepare(
              "SELECT t.venue_id, t.kind, t.value, COUNT(*) AS n FROM tag_votes t JOIN venues v ON v.id = t.venue_id WHERE v.moderation_status = 'approved' AND v.state = ? GROUP BY t.venue_id, t.kind, t.value",
            )
            .bind(stateCode)
            .all<{ venue_id: string; kind: TagKind; value: string; n: number }>()
        : db
            .prepare("SELECT venue_id, kind, value, COUNT(*) AS n FROM tag_votes GROUP BY venue_id, kind, value")
            .all<{ venue_id: string; kind: TagKind; value: string; n: number }>(),
      stateCode
        ? db
            .prepare(
              "SELECT r.id, r.venue_id, r.kind, r.details, r.field, r.effective_date, r.reporter_name, r.created_at FROM reports r JOIN venues v ON v.id = r.venue_id WHERE v.moderation_status = 'approved' AND v.state = ? ORDER BY r.created_at DESC, r.id DESC",
            )
            .bind(stateCode)
            .all<Record<string, unknown>>()
        : db
            .prepare(
              "SELECT id, venue_id, kind, details, field, effective_date, reporter_name, created_at FROM reports ORDER BY created_at DESC, id DESC",
            )
            .all<Record<string, unknown>>(),
      clientId
        ? db
            .prepare("SELECT venue_id, MAX(created_at) AS last FROM confirmations WHERE client_id = ? GROUP BY venue_id")
            .bind(clientId)
            .all<{ venue_id: string; last: string }>()
        : Promise.resolve(null),
      clientId
        ? db
            .prepare("SELECT venue_id, kind, value FROM tag_votes WHERE client_id = ?")
            .bind(clientId)
            .all<{ venue_id: string; kind: TagKind; value: string }>()
        : Promise.resolve(null),
    ]);

    const rows = venuesRes.results;
    const community = new Map<string, CommunityInfo>(rows.map((r) => [r.id, emptyCommunity()]));

    for (const row of confirmsRes.results) {
      const info = community.get(row.venue_id);
      if (!info) continue;
      info.confirmCount = Number(row.n);
      info.lastConfirmedAt = row.last;
    }
    for (const row of tagsRes.results) {
      const info = community.get(row.venue_id);
      if (!info) continue;
      (row.kind === "crowd" ? info.crowdVotes : info.floorVotes)[row.value] = Number(row.n);
    }
    for (const row of reportsRes.results) {
      const info = community.get(String(row.venue_id));
      if (info && info.reports.length < REPORTS_PER_VENUE) info.reports.push(toReport(row));
    }
    if (clientId) {
      for (const row of myConfirmsRes?.results ?? []) {
        const info = community.get(row.venue_id);
        if (info) info.mine.confirmedAt = row.last;
      }
      for (const row of myTagsRes?.results ?? []) {
        const info = community.get(row.venue_id);
        if (!info) continue;
        if (row.kind === "crowd") info.mine.crowdVote = row.value;
        else info.mine.floorVote = row.value;
      }
    }
    return rows.map((row) => toVenue(row, community.get(row.id)!));
  }

  async function confirm(venueId: string, clientId: string, now = new Date()) {
    await requireVenue(venueId);
    const mine = await db
      .prepare("SELECT MAX(created_at) AS last FROM confirmations WHERE client_id = ? AND venue_id = ?")
      .bind(clientId, venueId)
      .first<{ last: string | null }>();
    const recent = Boolean(mine?.last && now.getTime() - Date.parse(mine.last) < CONFIRM_COOLDOWN_MS);
    if (!recent) {
      await db
        .prepare("INSERT INTO confirmations (venue_id, client_id, created_at) VALUES (?, ?, ?)")
        .bind(venueId, clientId, now.toISOString())
        .run();
    }
    return { alreadyConfirmed: recent, community: await communityFor(venueId, clientId) };
  }

  async function vote(venueId: string, kind: TagKind, value: string, clientId: string, now = new Date()) {
    await requireVenue(venueId);
    const current = await db
      .prepare("SELECT value FROM tag_votes WHERE venue_id = ? AND kind = ? AND client_id = ?")
      .bind(venueId, kind, clientId)
      .first<{ value: string }>();
    if (current?.value === value) {
      await db
        .prepare("DELETE FROM tag_votes WHERE venue_id = ? AND kind = ? AND client_id = ?")
        .bind(venueId, kind, clientId)
        .run();
    } else {
      await db
        .prepare(
          `INSERT INTO tag_votes (venue_id, kind, value, client_id, created_at) VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (venue_id, kind, client_id) DO UPDATE SET value = excluded.value, created_at = excluded.created_at`,
        )
        .bind(venueId, kind, value, clientId, now.toISOString())
        .run();
    }
    return { community: await communityFor(venueId, clientId) };
  }

  async function addReport(venueId: string, input: ReportPayload, clientId: string, now = new Date()) {
    await requireVenue(venueId);
    await db
      .prepare(
        `INSERT INTO reports (venue_id, kind, details, field, effective_date, reporter_name, client_id, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        venueId,
        input.kind,
        input.details,
        input.kind === "missing_info" ? (input.field ?? "other") : (input.field ?? null),
        input.effectiveDate ?? null,
        input.reporterName ?? null,
        clientId,
        now.toISOString(),
      )
      .run();
    return { community: await communityFor(venueId, clientId) };
  }

  async function addSubmission(
    input: SubmitPayload,
    clientId: string,
    now = new Date(),
  ): Promise<Venue & { moderationStatus: ModerationStatus }> {
    const state = (input.state || "TX").toUpperCase();
    const hasCoords =
      typeof input.lat === "number" &&
      typeof input.lng === "number" &&
      Number.isFinite(input.lat) &&
      Number.isFinite(input.lng);
    let location: { lat: number; lng: number; metro: string; approximate: boolean } | null;
    if (state === "TX") {
      location = resolveLocation(input.city, input.lat, input.lng);
    } else if (hasCoords) {
      location = isInUSA(input.lat as number, input.lng as number)
        ? {
            lat: input.lat as number,
            lng: input.lng as number,
            metro: input.metro?.trim() || input.city.trim(),
            approximate: false,
          }
        : null;
    } else {
      location = null;
    }
    if (!location) {
      throw new LocationError(
        hasCoords
          ? "Those coordinates aren't in the USA — double-check latitude and longitude."
          : state === "TX"
            ? "We don't know that city's location yet — add latitude and longitude, or pick a listed city."
            : `We couldn't find that address in ${stateName(state)} — check the street address, city, and state.`,
      );
    }
    if (input.metro?.trim() && state !== "TX") location = { ...location, metro: input.metro.trim() };
    const lessonTime = timeRange(input.lessonStart, input.lessonEnd);
    const socialTime = timeRange(input.socialStart, input.socialEnd);
    const weekOfMonth = input.frequency === "monthly" && input.weekOfMonth?.length ? input.weekOfMonth : undefined;
    const videoId = parseYouTubeId(input.youtubeUrl);
    const id = `community-${slugify(input.name) || "dance"}-${randomHex(3)}`;

    const record: VenueRecord = {
      id,
      name: input.name,
      organizer: input.organizer,
      city: (state === "TX" ? findCity(input.city)?.name : null) ?? input.city,
      metro: location.metro,
      state,
      address: input.address,
      lat: Number(location.lat.toFixed(6)),
      lng: Number(location.lng.toFixed(6)),
      venueType: input.venueType,
      sizeTier: input.sizeTier,
      crowdSizeLabel: null,
      floorType: null,
      styles: input.styles,
      musicType: input.musicType,
      musicNotes: input.musicNotes ?? null,
      schedule: {
        frequency: input.frequency,
        daysOfWeek: input.daysOfWeek,
        ...(weekOfMonth ? { weekOfMonth } : {}),
        lessonTime,
        socialTime,
        scheduleSummary: buildScheduleSummary({
          frequency: input.frequency,
          daysOfWeek: input.daysOfWeek,
          weekOfMonth,
          lessonTime,
          socialTime,
        }),
      },
      beginnerLesson: input.beginnerLesson,
      lessonNotes: input.lessonNotes ?? null,
      coverCharge: input.coverCharge ?? null,
      ageLimit: null,
      parkingNotes: null,
      website: input.website ?? null,
      calendarUrl: null,
      sourcePlatform: "community_submission",
      lastVerified: centralNow(now).date,
      youtubeVideos: videoId
        ? [{ videoId, title: "Community-submitted clip", url: `https://www.youtube.com/watch?v=${videoId}` }]
        : [],
      description: input.description ?? null,
      isCollegeClub: input.isCollegeClub ?? false,
      locationApproximate: location.approximate,
      submittedBy: input.submittedBy ?? null,
    };

    await db
      .prepare(
        "INSERT INTO venues (id, origin, data, created_at, moderation_status, state) VALUES (?, 'community', ?, ?, 'pending', ?)",
      )
      .bind(id, JSON.stringify(record), now.toISOString(), state)
      .run();

    const row = await db.prepare(`SELECT ${VENUE_COLUMNS} FROM venues WHERE id = ?`).bind(id).first<VenueRow>();
    return { ...toVenue(row!, await communityFor(id, clientId)), moderationStatus: "pending" };
  }

  async function countByStatus(status: ModerationStatus): Promise<number> {
    const row = await db
      .prepare("SELECT COUNT(*) AS n FROM venues WHERE moderation_status = ?")
      .bind(status)
      .first<{ n: number }>();
    return Number(row?.n ?? 0);
  }

  async function toSubmission(row: VenueRow): Promise<AdminSubmission> {
    const venue = toVenue(row, await communityFor(row.id, null));
    return {
      ...venue,
      submittedAt: row.created_at,
      submittedBy: venue.submittedBy ?? null,
      moderationStatus: row.moderation_status,
      reviewedAt: row.reviewed_at ?? null,
      reviewNote: row.review_note ?? null,
    };
  }

  async function submissionCounts(): Promise<Record<ModerationStatus, number>> {
    const counts: Record<ModerationStatus, number> = { approved: 0, pending: 0, rejected: 0 };
    const res = await db
      .prepare("SELECT moderation_status AS status, COUNT(*) AS n FROM venues WHERE origin = 'community' GROUP BY moderation_status")
      .all<{ status: ModerationStatus; n: number }>();
    for (const row of res.results) {
      counts[row.status] = Number(row.n);
    }
    return counts;
  }

  async function listSubmissions(filter: SubmissionFilter = "pending") {
    const [rowsRes, counts] = await Promise.all([
      filter === "all"
        ? db
            .prepare(`SELECT ${VENUE_COLUMNS} FROM venues WHERE origin = 'community' ORDER BY created_at DESC, rowid DESC`)
            .all<VenueRow>()
        : db
            .prepare(
              `SELECT ${VENUE_COLUMNS} FROM venues WHERE origin = 'community' AND moderation_status = ? ORDER BY created_at DESC, rowid DESC`,
            )
            .bind(filter)
            .all<VenueRow>(),
      submissionCounts(),
    ]);
    const submissions = await Promise.all(rowsRes.results.map(toSubmission));
    return { submissions, counts };
  }

  async function getSubmission(id: string): Promise<AdminSubmission> {
    const row = await db.prepare(`SELECT ${VENUE_COLUMNS} FROM venues WHERE id = ?`).bind(id).first<VenueRow>();
    if (!row || row.origin !== "community") throw new NotFoundError(`No community submission with id ${id}`);
    return toSubmission(row);
  }

  async function reviewSubmission(
    id: string,
    status: "approved" | "rejected",
    note: string | null,
    now = new Date(),
  ): Promise<AdminSubmission> {
    await getSubmission(id);
    await db
      .prepare("UPDATE venues SET moderation_status = ?, reviewed_at = ?, review_note = ? WHERE id = ? AND origin = 'community'")
      .bind(status, now.toISOString(), note, id)
      .run();
    return getSubmission(id);
  }

  const approveSubmission = (id: string, now = new Date()) => reviewSubmission(id, "approved", null, now);
  const rejectSubmission = (id: string, note: string | null = null, now = new Date()) =>
    reviewSubmission(id, "rejected", note, now);

  async function listRecentReports(limit = ADMIN_REPORTS_LIMIT): Promise<AdminReport[]> {
    const res = await db
      .prepare(
        `SELECT r.id, r.venue_id, r.kind, r.details, r.field, r.effective_date, r.reporter_name, r.created_at,
                v.data AS venue_data, v.moderation_status AS venue_status
         FROM reports r JOIN venues v ON v.id = r.venue_id
         ORDER BY r.created_at DESC, r.id DESC LIMIT ?`,
      )
      .bind(limit)
      .all<Record<string, unknown>>();
    return res.results.map((row) => {
      const venue = JSON.parse(String(row.venue_data)) as VenueRecord;
      return {
        ...toReport(row),
        venueId: String(row.venue_id),
        venueName: venue.name,
        venueCity: venue.city,
        venueVisible: row.venue_status === "approved",
      };
    });
  }

  async function listRegions(): Promise<RegionsResponse> {
    const res = await db
      .prepare(
        `SELECT
           UPPER(COALESCE(NULLIF(TRIM(json_extract(data, '$.state')), ''), state, 'TX')) AS code,
           COALESCE(NULLIF(TRIM(json_extract(data, '$.metro')), ''), NULLIF(TRIM(json_extract(data, '$.city')), ''), 'Other') AS metro,
           COUNT(*) AS n
         FROM venues
         WHERE moderation_status = 'approved'
         GROUP BY 1, 2`,
      )
      .all<{ code: string; metro: string; n: number }>();
    const states = new Map<string, { count: number; metros: Map<string, number> }>();
    let totalVenues = 0;
    for (const row of res.results) {
      const n = Number(row.n);
      totalVenues += n;
      const entry = states.get(row.code) ?? { count: 0, metros: new Map<string, number>() };
      entry.count += n;
      entry.metros.set(row.metro, (entry.metros.get(row.metro) ?? 0) + n);
      states.set(row.code, entry);
    }
    const list = [...states]
      .map(([code, entry]) => ({
        code,
        name: stateName(code),
        count: entry.count,
        metros: [...entry.metros]
          .map(([name, count]) => ({ name, count }))
          .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)),
      }))
      .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
    return { states: list, totalVenues };
  }

  async function listSitemapLocations(): Promise<{ state: string; city: string; venueCount: number }[]> {
    const res = await db
      .prepare(
        `SELECT
           UPPER(COALESCE(NULLIF(TRIM(json_extract(data, '$.state')), ''), state, 'TX')) AS state,
           TRIM(json_extract(data, '$.city')) AS city,
           COUNT(*) AS venue_count
         FROM venues
         WHERE moderation_status = 'approved'
         GROUP BY 1, 2`,
      )
      .all<{ state: string; city: string; venue_count: number }>();
    return res.results.map((r) => ({ state: r.state, city: r.city, venueCount: Number(r.venue_count) }));
  }

  async function listStatesDirectoryCounts() {
    const [venueCitiesRes, bandCountsRes, gigCountsRes] = await Promise.all([
      db
        .prepare(
          `SELECT
             UPPER(COALESCE(NULLIF(TRIM(json_extract(data, '$.state')), ''), state, 'TX')) AS state,
             TRIM(json_extract(data, '$.city')) AS city,
             COUNT(*) AS n
           FROM venues
           WHERE moderation_status = 'approved'
           GROUP BY 1, 2`,
        )
        .all<{ state: string; city: string; n: number }>(),
      db
        .prepare("SELECT UPPER(COALESCE(state, 'TX')) AS state, COUNT(*) AS n FROM bands GROUP BY 1")
        .all<{ state: string; n: number }>(),
      db
        .prepare(
          "SELECT UPPER(COALESCE(b.state, 'TX')) AS state, COUNT(*) AS n FROM band_gigs g JOIN bands b ON b.id = g.band_id GROUP BY 1",
        )
        .all<{ state: string; n: number }>(),
    ]);
    return {
      venueCities: venueCitiesRes.results.map((r) => ({ state: r.state, city: r.city, count: Number(r.n) })),
      bandCounts: new Map(bandCountsRes.results.map((r) => [r.state, Number(r.n)])),
      gigCounts: new Map(gigCountsRes.results.map((r) => [r.state, Number(r.n)])),
    };
  }

  async function listStatsInputs() {
    const [venuesRes, bandsRes] = await Promise.all([
      db
        .prepare(
          `SELECT
             id,
             UPPER(COALESCE(NULLIF(TRIM(json_extract(data, '$.state')), ''), state, 'TX')) AS state,
             json_extract(data, '$.metro') AS metro,
             json_extract(data, '$.city') AS city,
             json_extract(data, '$.styles') AS styles,
             json_extract(data, '$.musicType') AS music_type,
             json_extract(data, '$.sizeTier') AS size_tier,
             json_extract(data, '$.schedule') AS schedule,
             json_extract(data, '$.beginnerLesson') AS beginner_lesson
           FROM venues
           WHERE moderation_status = 'approved'`,
        )
        .all<{
          id: string;
          state: string;
          metro: string;
          city: string;
          styles: string;
          music_type: VenueRecord["musicType"];
          size_tier: VenueRecord["sizeTier"];
          schedule: string;
          beginner_lesson: number | boolean;
        }>(),
      db
        .prepare(
          `SELECT
             id,
             UPPER(COALESCE(state, 'TX')) AS state,
             json_extract(data, '$.metro') AS metro,
             json_extract(data, '$.city') AS city
           FROM bands`,
        )
        .all<{ id: string; state: string; metro: string; city: string }>(),
    ]);

    const venues = venuesRes.results.map((r) => ({
      id: r.id,
      state: r.state,
      metro: r.metro || r.city || "",
      city: r.city || "",
      styles: r.styles ? (JSON.parse(r.styles) as string[]) : [],
      musicType: r.music_type,
      sizeTier: r.size_tier,
      schedule: JSON.parse(r.schedule) as VenueRecord["schedule"],
      beginnerLesson: Boolean(r.beginner_lesson),
    }));

    const bands = bandsRes.results.map((r) => ({
      id: r.id,
      state: r.state,
      metro: r.metro || r.city || "",
      city: r.city || "",
    }));

    return { venues, bands };
  }

  // ---- Bands -----------------------------------------------------------------

  async function getBand(id: string): Promise<Band | null> {
    const [row, gigsRes] = await Promise.all([
      db.prepare("SELECT id, data, state FROM bands WHERE id = ?").bind(id).first<BandRow>(),
      db
        .prepare("SELECT data FROM band_gigs WHERE band_id = ? ORDER BY sort_order ASC, id ASC")
        .bind(id)
        .all<{ data: string }>(),
    ]);
    if (!row) return null;
    const meta = JSON.parse(row.data) as Omit<Band, "gigs">;
    const gigs = gigsRes.results.map((g) => JSON.parse(g.data) as BandGig);
    return { ...meta, state: (row.state || meta.state || "TX").toUpperCase(), gigs };
  }

  async function listBands(query: BandQuery = {}): Promise<Band[]> {
    const stateCode = query.state ? query.state.trim().toUpperCase() : null;
    const [bandsRes, gigsRes] = await Promise.all([
      stateCode
        ? db
            .prepare("SELECT id, data, state FROM bands WHERE state = ? ORDER BY sort_order ASC, rowid ASC")
            .bind(stateCode)
            .all<BandRow>()
        : db.prepare("SELECT id, data, state FROM bands ORDER BY sort_order ASC, rowid ASC").all<BandRow>(),
      stateCode
        ? db
            .prepare(
              "SELECT g.band_id, g.data FROM band_gigs g JOIN bands b ON b.id = g.band_id WHERE b.state = ? ORDER BY g.sort_order ASC, g.id ASC",
            )
            .bind(stateCode)
            .all<{ band_id: string; data: string }>()
        : db.prepare("SELECT band_id, data FROM band_gigs ORDER BY sort_order ASC, id ASC").all<{ band_id: string; data: string }>(),
    ]);

    const gigsByBand = new Map<string, BandGig[]>();
    for (const g of gigsRes.results) {
      const list = gigsByBand.get(g.band_id) ?? [];
      list.push(JSON.parse(g.data) as BandGig);
      gigsByBand.set(g.band_id, list);
    }

    let bands: Band[] = bandsRes.results.map((row) => {
      const meta = JSON.parse(row.data) as Omit<Band, "gigs">;
      return {
        ...meta,
        state: (row.state || meta.state || "TX").toUpperCase(),
        gigs: gigsByBand.get(row.id) ?? [],
      };
    });

    if (query.state) {
      const state = query.state.trim().toUpperCase();
      bands = bands.filter((b) => b.state === state);
    }
    if (query.metro) {
      const key = metroKey(query.metro);
      bands = bands.filter((b) => metroKey(b.metro) === key || metroKey(b.city) === key);
    }
    if (query.style) {
      const style = normalizeText(query.style);
      bands = bands.filter(
        (b) => b.styles.some((s) => normalizeText(s) === style) || normalizeText(b.subgenre).includes(style),
      );
    }
    if (query.q) {
      const terms = normalizeText(query.q).split(/\s+/).filter(Boolean);
      bands = bands.filter((b) => {
        const text = normalizeText(
          [
            b.name,
            b.city,
            b.metro,
            b.subgenre,
            b.bio ?? "",
            b.styles.join(" "),
            b.members.join(" "),
            b.gigs.map((g) => `${g.venueName} ${g.city}`).join(" "),
          ].join(" | "),
        );
        return terms.every((t) => text.includes(t));
      });
    }
    return bands;
  }

  async function bandsByVenue(state?: string | null): Promise<Map<string, VenueBandSummary[]>> {
    const map = new Map<string, VenueBandSummary[]>();
    const stateCode = state ? state.trim().toUpperCase() : null;
    const res = stateCode
      ? await db
          .prepare(
            `SELECT
               g.band_id,
               g.venue_id,
               CASE WHEN json_extract(g.data, '$.specialEventId') IS NOT NULL THEN 'See special event at ' || coalesce(json_extract(g.data, '$.venueName'), 'this venue') ELSE json_extract(g.data, '$.scheduleText') END AS schedule_text,
               json_extract(b.data, '$.name') AS band_name,
               json_extract(b.data, '$.subgenre') AS subgenre
             FROM band_gigs g JOIN bands b ON b.id = g.band_id
             WHERE g.venue_id IS NOT NULL AND b.state = ?
             ORDER BY b.sort_order ASC, g.sort_order ASC, g.id ASC`,
          )
          .bind(stateCode)
          .all<{ band_id: string; venue_id: string; schedule_text: string; band_name: string; subgenre: string }>()
      : await db
          .prepare(
            `SELECT
               g.band_id,
               g.venue_id,
               CASE WHEN json_extract(g.data, '$.specialEventId') IS NOT NULL THEN 'See special event at ' || coalesce(json_extract(g.data, '$.venueName'), 'this venue') ELSE json_extract(g.data, '$.scheduleText') END AS schedule_text,
               json_extract(b.data, '$.name') AS band_name,
               json_extract(b.data, '$.subgenre') AS subgenre
             FROM band_gigs g JOIN bands b ON b.id = g.band_id
             WHERE g.venue_id IS NOT NULL
             ORDER BY b.sort_order ASC, g.sort_order ASC, g.id ASC`,
          )
          .all<{ band_id: string; venue_id: string; schedule_text: string; band_name: string; subgenre: string }>();

    for (const row of res.results) {
      const list = map.get(row.venue_id) ?? [];
      const existing = list.find((b) => b.id === row.band_id);
      if (existing) {
        if (row.schedule_text && !existing.scheduleText.includes(row.schedule_text)) {
          existing.scheduleText += `; ${row.schedule_text}`;
        }
      } else {
        list.push({
          id: row.band_id,
          name: row.band_name,
          scheduleText: row.schedule_text || "",
          subgenre: row.subgenre || "",
        });
      }
      map.set(row.venue_id, list);
    }
    return map;
  }

  // ---- Contact messages ------------------------------------------------------

  const contact = {
    async get(id: string): Promise<ContactMessage | null> {
      const row = await db
        .prepare(`SELECT ${CONTACT_COLUMNS} FROM contact_messages WHERE id = ?`)
        .bind(id)
        .first<ContactRow>();
      return row ? toContactMessage(row) : null;
    },
    async add(input: { name: string; email: string; topic: ContactTopic; message: string }): Promise<ContactMessage> {
      const id = crypto.randomUUID();
      await db
        .prepare(
          "INSERT INTO contact_messages (id, name, email, topic, message, status, created_at) VALUES (?, ?, ?, ?, ?, 'unread', ?)",
        )
        .bind(id, input.name, input.email, input.topic, input.message, new Date().toISOString())
        .run();
      return (await contact.get(id))!;
    },
    async list(status: ContactStatus | "all" = "all"): Promise<ContactMessage[]> {
      const res =
        status === "all"
          ? await db
              .prepare(`SELECT ${CONTACT_COLUMNS} FROM contact_messages ORDER BY created_at DESC, rowid DESC`)
              .all<ContactRow>()
          : await db
              .prepare(`SELECT ${CONTACT_COLUMNS} FROM contact_messages WHERE status = ? ORDER BY created_at DESC, rowid DESC`)
              .bind(status)
              .all<ContactRow>();
      return res.results.map(toContactMessage);
    },
    async counts(): Promise<ContactCounts> {
      const counts: ContactCounts = { unread: 0, read: 0, resolved: 0, total: 0 };
      const res = await db
        .prepare("SELECT status, COUNT(*) AS c FROM contact_messages GROUP BY status")
        .all<{ status: ContactStatus; c: number }>();
      for (const row of res.results) {
        counts[row.status] = Number(row.c);
        counts.total += Number(row.c);
      }
      return counts;
    },
    async setStatus(id: string, status: ContactStatus): Promise<ContactMessage | null> {
      const current = await contact.get(id);
      if (!current) return null;
      let readAt = current.readAt;
      if (current.status === "unread" && status !== "unread" && !readAt) readAt = new Date().toISOString();
      if (status === "unread") readAt = null;
      await db
        .prepare("UPDATE contact_messages SET status = ?, read_at = ? WHERE id = ?")
        .bind(status, readAt, id)
        .run();
      return contact.get(id);
    },
    async delete(id: string): Promise<boolean> {
      const res = await db.prepare("DELETE FROM contact_messages WHERE id = ?").bind(id).run();
      return Number(res.meta?.changes ?? 0) > 0;
    },
  };

  return {
    listVenues,
    listVenuesByStateLight,
    listCrossStateGigVenues,
    listPerformerBands,
    listRegions,
    listSitemapLocations,
    listStatesDirectoryCounts,
    listStatsInputs,
    getVenue,
    listBands,
    listSpecialEvents: (query?: SpecialEventQuery) => listSpecialEvents(db, query),
    getBand,
    bandsByVenue,
    confirm,
    vote,
    addReport,
    addSubmission,
    countByStatus,
    listSubmissions,
    approveSubmission,
    rejectSubmission,
    listRecentReports,
    contact,
  };
}

export type D1Store = ReturnType<typeof createD1Store>;
