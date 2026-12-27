import { randomBytes } from "node:crypto";
import type { DatabaseSync } from "node:sqlite";
import { findCity, findOklahomaCity, resolveLocation, resolveOklahomaLocation } from "../shared/cities";
import { isInUSA, stateName } from "../shared/states";
import type { RegionsResponse } from "../shared/types";
import { buildScheduleSummary, centralNow, formatHHMM } from "../shared/schedule";
import type {
  AdminReport,
  AdminSubmission,
  CommunityInfo,
  CommunityReport,
  ModerationStatus,
  ReportKind,
  SpecialEvent,
  SubmissionFilter,
  TagKind,
  Venue,
  VenueRecord,
} from "../shared/types";
import { createBandStore } from "./bands";
import { createContactStore } from "./contact";
import { parseYouTubeId } from "../shared/youtube";
import type { ReportPayload, SubmitPayload } from "./validation";

/** A client can re-confirm the same venue once this much time has passed. */
const CONFIRM_COOLDOWN_MS = 20 * 60 * 60 * 1000;
const REPORTS_PER_VENUE = 12;

interface VenueRow {
  id: string;
  origin: "seed" | "community";
  data: string;
  created_at: string;
  moderation_status: ModerationStatus;
  reviewed_at: string | null;
  review_note: string | null;
  state?: string | null;
}

const VENUE_COLUMNS = "id, origin, data, created_at, moderation_status, reviewed_at, review_note, state";
const ADMIN_REPORTS_LIMIT = 100;

export class NotFoundError extends Error {}
export class LocationError extends Error {}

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

function timeRange(start?: string | null, end?: string | null): string | null {
  const s = start ? formatHHMM(start) : null;
  if (!s) return null;
  const e = end ? formatHHMM(end) : null;
  return e ? `${s} – ${e}` : s;
}

export function createStore(db: DatabaseSync) {
  const stmts = {
    allVenues: db.prepare(
      `SELECT ${VENUE_COLUMNS} FROM venues WHERE moderation_status = 'approved' ORDER BY origin DESC, rowid ASC`,
    ),
    venue: db.prepare(`SELECT ${VENUE_COLUMNS} FROM venues WHERE id = ? AND moderation_status = 'approved'`),
    venueAny: db.prepare(`SELECT ${VENUE_COLUMNS} FROM venues WHERE id = ?`),
    venueExists: db.prepare("SELECT 1 AS ok FROM venues WHERE id = ? AND moderation_status = 'approved'"),
    countByStatus: db.prepare("SELECT COUNT(*) AS n FROM venues WHERE moderation_status = ?"),
    submissionsAll: db.prepare(
      `SELECT ${VENUE_COLUMNS} FROM venues WHERE origin = 'community' ORDER BY created_at DESC, rowid DESC`,
    ),
    submissionsByStatus: db.prepare(
      `SELECT ${VENUE_COLUMNS} FROM venues WHERE origin = 'community' AND moderation_status = ? ORDER BY created_at DESC, rowid DESC`,
    ),
    submissionCounts: db.prepare(
      "SELECT moderation_status AS status, COUNT(*) AS n FROM venues WHERE origin = 'community' GROUP BY moderation_status",
    ),
    setModeration: db.prepare(
      "UPDATE venues SET moderation_status = ?, reviewed_at = ?, review_note = ? WHERE id = ? AND origin = 'community'",
    ),
    recentReports: db.prepare(
      `SELECT r.id, r.venue_id, r.kind, r.details, r.field, r.effective_date, r.reporter_name, r.created_at,
              v.data AS venue_data, v.moderation_status AS venue_status
       FROM reports r JOIN venues v ON v.id = r.venue_id
       ORDER BY r.created_at DESC, r.id DESC LIMIT ?`,
    ),
    confirmStats: db.prepare(
      "SELECT venue_id, COUNT(*) AS n, MAX(created_at) AS last FROM confirmations GROUP BY venue_id",
    ),
    confirmStatsFor: db.prepare(
      "SELECT COUNT(*) AS n, MAX(created_at) AS last FROM confirmations WHERE venue_id = ?",
    ),
    myConfirms: db.prepare(
      "SELECT venue_id, MAX(created_at) AS last FROM confirmations WHERE client_id = ? GROUP BY venue_id",
    ),
    myConfirmFor: db.prepare(
      "SELECT MAX(created_at) AS last FROM confirmations WHERE client_id = ? AND venue_id = ?",
    ),
    insertConfirm: db.prepare("INSERT INTO confirmations (venue_id, client_id, created_at) VALUES (?, ?, ?)"),
    tagTallies: db.prepare("SELECT venue_id, kind, value, COUNT(*) AS n FROM tag_votes GROUP BY venue_id, kind, value"),
    tagTalliesFor: db.prepare("SELECT kind, value, COUNT(*) AS n FROM tag_votes WHERE venue_id = ? GROUP BY kind, value"),
    myTags: db.prepare("SELECT venue_id, kind, value FROM tag_votes WHERE client_id = ?"),
    myTagsFor: db.prepare("SELECT kind, value FROM tag_votes WHERE client_id = ? AND venue_id = ?"),
    myTag: db.prepare("SELECT value FROM tag_votes WHERE venue_id = ? AND kind = ? AND client_id = ?"),
    upsertTag: db.prepare(
      `INSERT INTO tag_votes (venue_id, kind, value, client_id, created_at) VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (venue_id, kind, client_id) DO UPDATE SET value = excluded.value, created_at = excluded.created_at`,
    ),
    deleteTag: db.prepare("DELETE FROM tag_votes WHERE venue_id = ? AND kind = ? AND client_id = ?"),
    reports: db.prepare(
      "SELECT id, venue_id, kind, details, field, effective_date, reporter_name, created_at FROM reports ORDER BY created_at DESC, id DESC",
    ),
    reportsFor: db.prepare(
      "SELECT id, venue_id, kind, details, field, effective_date, reporter_name, created_at FROM reports WHERE venue_id = ? ORDER BY created_at DESC, id DESC LIMIT ?",
    ),
    insertReport: db.prepare(
      `INSERT INTO reports (venue_id, kind, details, field, effective_date, reporter_name, client_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    ),
    insertVenue: db.prepare(
      "INSERT INTO venues (id, origin, data, created_at, moderation_status, state) VALUES (?, 'community', ?, ?, 'pending', ?)",
    ),
  };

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

  function communityFor(venueId: string, clientId: string | null): CommunityInfo {
    const info = emptyCommunity();
    const stats = stmts.confirmStatsFor.get(venueId) as { n: number; last: string | null };
    info.confirmCount = Number(stats.n);
    info.lastConfirmedAt = stats.last ?? null;
    for (const row of stmts.tagTalliesFor.all(venueId) as { kind: TagKind; value: string; n: number }[]) {
      (row.kind === "crowd" ? info.crowdVotes : info.floorVotes)[row.value] = Number(row.n);
    }
    info.reports = (stmts.reportsFor.all(venueId, REPORTS_PER_VENUE) as Record<string, unknown>[]).map(toReport);
    if (clientId) {
      const mine = stmts.myConfirmFor.get(clientId, venueId) as { last: string | null };
      info.mine.confirmedAt = mine.last ?? null;
      for (const row of stmts.myTagsFor.all(clientId, venueId) as { kind: TagKind; value: string }[]) {
        if (row.kind === "crowd") info.mine.crowdVote = row.value;
        else info.mine.floorVote = row.value;
      }
    }
    return info;
  }

  function requireVenue(venueId: string): void {
    if (!stmts.venueExists.get(venueId)) throw new NotFoundError(`No venue with id ${venueId}`);
  }

  function getVenue(venueId: string, clientId: string | null): Venue {
    const row = stmts.venue.get(venueId) as VenueRow | undefined;
    if (!row) throw new NotFoundError(`No venue with id ${venueId}`);
    return toVenue(row, communityFor(venueId, clientId));
  }

  function listVenues(clientId: string | null): Venue[] {
    const rows = stmts.allVenues.all() as unknown as VenueRow[];
    const community = new Map<string, CommunityInfo>(rows.map((r) => [r.id, emptyCommunity()]));
    for (const row of stmts.confirmStats.all() as { venue_id: string; n: number; last: string }[]) {
      const info = community.get(row.venue_id);
      if (!info) continue;
      info.confirmCount = Number(row.n);
      info.lastConfirmedAt = row.last;
    }
    for (const row of stmts.tagTallies.all() as { venue_id: string; kind: TagKind; value: string; n: number }[]) {
      const info = community.get(row.venue_id);
      if (!info) continue;
      (row.kind === "crowd" ? info.crowdVotes : info.floorVotes)[row.value] = Number(row.n);
    }
    for (const row of stmts.reports.all() as Record<string, unknown>[]) {
      const info = community.get(String(row.venue_id));
      if (info && info.reports.length < REPORTS_PER_VENUE) info.reports.push(toReport(row));
    }
    if (clientId) {
      for (const row of stmts.myConfirms.all(clientId) as { venue_id: string; last: string }[]) {
        const info = community.get(row.venue_id);
        if (info) info.mine.confirmedAt = row.last;
      }
      for (const row of stmts.myTags.all(clientId) as { venue_id: string; kind: TagKind; value: string }[]) {
        const info = community.get(row.venue_id);
        if (!info) continue;
        if (row.kind === "crowd") info.mine.crowdVote = row.value;
        else info.mine.floorVote = row.value;
      }
    }
    return rows.map((row) => toVenue(row, community.get(row.id)!));
  }

  function confirm(venueId: string, clientId: string, now = new Date()) {
    requireVenue(venueId);
    const mine = stmts.myConfirmFor.get(clientId, venueId) as { last: string | null };
    const recent = mine.last && now.getTime() - Date.parse(mine.last) < CONFIRM_COOLDOWN_MS;
    if (!recent) stmts.insertConfirm.run(venueId, clientId, now.toISOString());
    return { alreadyConfirmed: Boolean(recent), community: communityFor(venueId, clientId) };
  }

  /** Voting the same value twice withdraws the vote. */
  function vote(venueId: string, kind: TagKind, value: string, clientId: string, now = new Date()) {
    requireVenue(venueId);
    const current = stmts.myTag.get(venueId, kind, clientId) as { value: string } | undefined;
    if (current?.value === value) stmts.deleteTag.run(venueId, kind, clientId);
    else stmts.upsertTag.run(venueId, kind, value, clientId, now.toISOString());
    return { community: communityFor(venueId, clientId) };
  }

  function addReport(venueId: string, input: ReportPayload, clientId: string, now = new Date()) {
    requireVenue(venueId);
    stmts.insertReport.run(
      venueId,
      input.kind,
      input.details,
      input.kind === "missing_info" ? (input.field ?? "other") : (input.field ?? null),
      input.effectiveDate ?? null,
      input.reporterName ?? null,
      clientId,
      now.toISOString(),
    );
    return { community: communityFor(venueId, clientId) };
  }

  function addSubmission(input: SubmitPayload, clientId: string, now = new Date()): Venue & { moderationStatus: ModerationStatus } {
    const state = (input.state || "TX").toUpperCase();
    const hasCoords =
      typeof input.lat === "number" && typeof input.lng === "number" && Number.isFinite(input.lat) && Number.isFinite(input.lng);
    let location: { lat: number; lng: number; metro: string; approximate: boolean } | null;
    if (state === "TX") {
      location = resolveLocation(input.city, input.lat, input.lng);
    } else if (state === "OK") {
      location = resolveOklahomaLocation(input.city, input.lat, input.lng);
    } else if (hasCoords) {
      location = isInUSA(input.lat as number, input.lng as number)
        ? { lat: input.lat as number, lng: input.lng as number, metro: input.metro?.trim() || input.city.trim(), approximate: false }
        : null;
    } else {
      location = null;
    }
    if (!location) {
      throw new LocationError(
        hasCoords
          ? "Those coordinates aren't in the USA — double-check latitude and longitude."
          : state === "TX" || state === "OK"
            ? "We don't know that city's location yet — add latitude and longitude, or pick a listed city."
            : `We couldn't find that address in ${stateName(state)} — check the street address, city, and state.`,
      );
    }
    if (input.metro?.trim() && state !== "TX") location = { ...location, metro: input.metro.trim() };
    const lessonTime = timeRange(input.lessonStart, input.lessonEnd);
    const socialTime = timeRange(input.socialStart, input.socialEnd);
    const weekOfMonth = input.frequency === "monthly" && input.weekOfMonth?.length ? input.weekOfMonth : undefined;
    const videoId = parseYouTubeId(input.youtubeUrl);
    const id = `community-${slugify(input.name) || "dance"}-${randomBytes(3).toString("hex")}`;

    const record: VenueRecord = {
      id,
      name: input.name,
      organizer: input.organizer,
      city:
        (state === "TX"
          ? findCity(input.city)?.name
          : state === "OK"
            ? findOklahomaCity(input.city)?.name
            : null) ?? input.city,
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
    // Community submissions are held for review and stay off the public map until approved.
    stmts.insertVenue.run(id, JSON.stringify(record), now.toISOString(), state);
    const row = stmts.venueAny.get(id) as unknown as VenueRow;
    return { ...toVenue(row, communityFor(id, clientId)), moderationStatus: "pending" };
  }

  function countByStatus(status: ModerationStatus): number {
    return Number((stmts.countByStatus.get(status) as { n: number }).n);
  }

  function toSubmission(row: VenueRow): AdminSubmission {
    const venue = toVenue(row, communityFor(row.id, null));
    return {
      ...venue,
      submittedAt: row.created_at,
      submittedBy: venue.submittedBy ?? null,
      moderationStatus: row.moderation_status,
      reviewedAt: row.reviewed_at ?? null,
      reviewNote: row.review_note ?? null,
    };
  }

  function submissionCounts(): Record<ModerationStatus, number> {
    const counts: Record<ModerationStatus, number> = { approved: 0, pending: 0, rejected: 0 };
    for (const row of stmts.submissionCounts.all() as { status: ModerationStatus; n: number }[]) {
      counts[row.status] = Number(row.n);
    }
    return counts;
  }

  function listSubmissions(filter: SubmissionFilter = "pending") {
    const rows = (
      filter === "all" ? stmts.submissionsAll.all() : stmts.submissionsByStatus.all(filter)
    ) as unknown as VenueRow[];
    return { submissions: rows.map(toSubmission), counts: submissionCounts() };
  }

  function getSubmission(id: string): AdminSubmission {
    const row = stmts.venueAny.get(id) as VenueRow | undefined;
    if (!row || row.origin !== "community") throw new NotFoundError(`No community submission with id ${id}`);
    return toSubmission(row);
  }

  function reviewSubmission(
    id: string,
    status: "approved" | "rejected",
    note: string | null,
    now = new Date(),
  ): AdminSubmission {
    getSubmission(id);
    stmts.setModeration.run(status, now.toISOString(), note, id);
    return getSubmission(id);
  }

  const approveSubmission = (id: string, now = new Date()) => reviewSubmission(id, "approved", null, now);
  const rejectSubmission = (id: string, note: string | null = null, now = new Date()) =>
    reviewSubmission(id, "rejected", note, now);

  function listRecentReports(limit = ADMIN_REPORTS_LIMIT): AdminReport[] {
    return (stmts.recentReports.all(limit) as Record<string, unknown>[]).map((row) => {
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

  function listRegions(): RegionsResponse {
    const rows = db
      .prepare("SELECT data, state FROM venues WHERE moderation_status = 'approved'")
      .all() as { data: string; state: string | null }[];
    const states = new Map<string, { count: number; metros: Map<string, number> }>();
    for (const row of rows) {
      const record = JSON.parse(row.data) as VenueRecord;
      const code = (record.state || row.state || "TX").toUpperCase();
      const metro = (record.metro || record.city || "Other").trim();
      const entry = states.get(code) ?? { count: 0, metros: new Map<string, number>() };
      entry.count += 1;
      entry.metros.set(metro, (entry.metros.get(metro) ?? 0) + 1);
      states.set(code, entry);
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
    return { states: list, totalVenues: rows.length };
  }

  function listSpecialEvents(query: { state?: string | null; tag?: string | null; includePast?: boolean } = {}): SpecialEvent[] {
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
    const rows = db
      .prepare(`SELECT data FROM special_events ${where} ORDER BY date ASC, state ASC, id ASC`)
      .all(...params) as { data: string }[];
    let events = rows.map((r) => JSON.parse(r.data) as SpecialEvent);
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

  const bands = createBandStore(db);
  const contact = createContactStore(db);

  return {
    listVenues,
    listRegions,
    getVenue,
    listBands: bands.listBands,
    listSpecialEvents,
    getBand: bands.getBand,
    bandsByVenue: bands.bandsByVenue,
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

export type Store = ReturnType<typeof createStore>;
