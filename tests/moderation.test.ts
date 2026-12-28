import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { loadAdminPasscode } from "../server/admin";
import { createApp } from "../server/app";
import { openDatabase, SEED_VENUES } from "../server/db";
import { createStore } from "../server/store";
import type { AdminSubmission, Venue } from "../shared/types";

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "swingmap-moderation-"));
const CLIENT = "moderation-client-1";
const PASS = "test-passcode-123";

const submission = {
  name: "Moderation Test Swing",
  organizer: "Test Swing Club",
  city: "Waco",
  address: "123 Austin Ave, Waco, TX 76701",
  venueType: "hall",
  sizeTier: "small",
  frequency: "weekly",
  daysOfWeek: [4],
  socialStart: "20:00",
  socialEnd: "23:00",
  styles: ["Lindy Hop"],
  musicType: "dj",
  beginnerLesson: true,
  submittedBy: "Tester",
};

function makeApp(name: string) {
  const db = openDatabase(path.join(tmp, `${name}.db`));
  const app = createApp({ store: createStore(db), adminPasscode: PASS, requireAdminPasscode: true });
  return { db, app };
}

async function submit(app: ReturnType<typeof createApp>, name: string) {
  const res = await request(app).post("/api/venues").set("x-client-id", CLIENT).send({ ...submission, name }).expect(201);
  return res.body.venue as Venue & { moderationStatus: string };
}

async function publicIds(app: ReturnType<typeof createApp>) {
  const res = await request(app).get("/api/venues").expect(200);
  return (res.body.venues as Venue[]).map((v) => v.id);
}

afterAll(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

describe("moderation queue", () => {
  const { db, app } = makeApp("queue");
  afterAll(() => db.close());

  it("marks all seeded venues approved", () => {
    const rows = db.prepare("SELECT moderation_status AS s, COUNT(*) AS n FROM venues GROUP BY s").all() as {
      s: string;
      n: number;
    }[];
    expect(rows).toEqual([{ s: "approved", n: SEED_VENUES.length }]);
  });

  it("holds new submissions as pending and hides them from public endpoints", async () => {
    const venue = await submit(app, "Pending Swing Night");
    expect(venue.moderationStatus).toBe("pending");
    expect(await publicIds(app)).not.toContain(venue.id);
    expect(await publicIds(app)).toHaveLength(SEED_VENUES.length);
    await request(app).get(`/api/venues/${venue.id}`).expect(404);
    // Pending venues can't be confirmed, tagged or reported publicly either.
    await request(app).post(`/api/venues/${venue.id}/confirm`).set("x-client-id", CLIENT).expect(404);

    const health = await request(app).get("/api/health").expect(200);
    expect(health.body).toMatchObject({ ok: true, venues: SEED_VENUES.length, pendingSubmissions: 1 });

    const queue = await request(app).get("/api/admin/submissions").set("X-Admin-Passcode", PASS).expect(200);
    const found = (queue.body.submissions as AdminSubmission[]).find((s) => s.id === venue.id)!;
    expect(found).toMatchObject({
      name: "Pending Swing Night",
      submittedBy: "Tester",
      moderationStatus: "pending",
      reviewedAt: null,
      reviewNote: null,
    });
    expect(found.submittedAt).toBeTruthy();
    expect(queue.body.counts.pending).toBe(1);
  });

  it("rejects admin requests with a missing or wrong passcode", async () => {
    await request(app).get("/api/admin/submissions").expect(401);
    await request(app).get("/api/admin/submissions").set("X-Admin-Passcode", "wrong").expect(401);
    await request(app).get("/api/admin/submissions").set("Authorization", "Bearer nope").expect(401);
    await request(app).post("/api/admin/submissions/x/approve").expect(401);
    await request(app).post("/api/admin/submissions/x/reject").expect(401);
    await request(app).get("/api/admin/reports").expect(401);
    await request(app).get("/api/admin/submissions").set("Authorization", `Bearer ${PASS}`).expect(200);
  });

  it("approving a submission makes it public", async () => {
    const venue = await submit(app, "Approve Me Swing");
    expect(await publicIds(app)).not.toContain(venue.id);
    const res = await request(app)
      .post(`/api/admin/submissions/${venue.id}/approve`)
      .set("X-Admin-Passcode", PASS)
      .expect(200);
    expect(res.body.submission).toMatchObject({ id: venue.id, moderationStatus: "approved" });
    expect(res.body.submission.reviewedAt).toBeTruthy();
    expect(await publicIds(app)).toContain(venue.id);
    const detail = await request(app).get(`/api/venues/${venue.id}`).expect(200);
    expect(detail.body.venue.origin).toBe("community");

    const approved = await request(app)
      .get("/api/admin/submissions?status=approved")
      .set("X-Admin-Passcode", PASS)
      .expect(200);
    expect((approved.body.submissions as AdminSubmission[]).map((s) => s.id)).toContain(venue.id);
  });

  it("rejecting a submission keeps it hidden and stores the note", async () => {
    const venue = await submit(app, "Reject Me Swing");
    const res = await request(app)
      .post(`/api/admin/submissions/${venue.id}/reject`)
      .set("X-Admin-Passcode", PASS)
      .send({ note: "Duplicate listing" })
      .expect(200);
    expect(res.body.submission).toMatchObject({
      id: venue.id,
      moderationStatus: "rejected",
      reviewNote: "Duplicate listing",
    });
    expect(await publicIds(app)).not.toContain(venue.id);
    await request(app).get(`/api/venues/${venue.id}`).expect(404);

    const rejected = await request(app)
      .get("/api/admin/submissions?status=rejected")
      .set("X-Admin-Passcode", PASS)
      .expect(200);
    expect((rejected.body.submissions as AdminSubmission[]).map((s) => s.id)).toContain(venue.id);
    const all = await request(app).get("/api/admin/submissions?status=all").set("X-Admin-Passcode", PASS).expect(200);
    expect((all.body.submissions as AdminSubmission[]).length).toBeGreaterThanOrEqual(3);
    await request(app).get("/api/admin/submissions?status=bogus").set("X-Admin-Passcode", PASS).expect(400);
    await request(app).post(`/api/admin/submissions/austin-swing-syndicate-thursday/approve`).set("X-Admin-Passcode", PASS).expect(404);
  });

  it("lists recent community reports for admins", async () => {
    await request(app)
      .post("/api/venues/donns-depot-live-swing/reports")
      .set("x-client-id", CLIENT)
      .send({ kind: "time_change", details: "Starts at 9 now", reporterName: "Pat" })
      .expect(201);
    const res = await request(app).get("/api/admin/reports").set("X-Admin-Passcode", PASS).expect(200);
    expect(res.body.reports[0]).toMatchObject({
      venueId: "donns-depot-live-swing",
      kind: "time_change",
      details: "Starts at 9 now",
      reporterName: "Pat",
      venueVisible: true,
    });
    expect(res.body.reports[0].venueName).toBeTruthy();
  });
});

describe("migration of a pre-moderation database", () => {
  it("adds moderation columns without losing existing rows", async () => {
    const file = path.join(tmp, "legacy.db");
    const legacy = new DatabaseSync(file);
    legacy.exec(`CREATE TABLE venues (
      id TEXT PRIMARY KEY,
      origin TEXT NOT NULL,
      data TEXT NOT NULL,
      created_at TEXT NOT NULL
    );`);
    legacy
      .prepare("INSERT INTO venues (id, origin, data, created_at) VALUES (?, 'community', ?, ?)")
      .run("community-legacy-abc123", JSON.stringify({ id: "community-legacy-abc123", name: "Legacy Dance", styles: [] }), "2026-12-01T00:00:00.000Z");
    legacy.close();

    const db = openDatabase(file);
    const cols = (db.prepare("PRAGMA table_info(venues)").all() as { name: string }[]).map((c) => c.name);
    expect(cols).toEqual(expect.arrayContaining(["moderation_status", "reviewed_at", "review_note"]));
    const legacyRow = db.prepare("SELECT moderation_status AS s FROM venues WHERE id = 'community-legacy-abc123'").get() as { s: string };
    expect(legacyRow.s).toBe("approved");
    const app = createApp({ store: createStore(db), adminPasscode: PASS, requireAdminPasscode: true });
    const ids = await publicIds(app);
    expect(ids).toHaveLength(SEED_VENUES.length + 1);
    expect(ids).toContain("community-legacy-abc123");
    db.close();
  });
});

describe("admin passcode file", () => {
  it("generates and persists a 16-char passcode with owner-only permissions", () => {
    const file = path.join(tmp, ".admin-passcode");
    const saved = process.env.SWINGMAP_ADMIN_PASSCODE;
    delete process.env.SWINGMAP_ADMIN_PASSCODE;
    try {
      const first = loadAdminPasscode(file);
      expect(first).toMatch(/^[A-Za-z0-9]{16}$/);
      expect(loadAdminPasscode(file)).toBe(first);
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
      process.env.SWINGMAP_ADMIN_PASSCODE = "from-env";
      expect(loadAdminPasscode(file)).toBe("from-env");
    } finally {
      if (saved === undefined) delete process.env.SWINGMAP_ADMIN_PASSCODE;
      else process.env.SWINGMAP_ADMIN_PASSCODE = saved;
    }
  });
});

describe("Country Swing style", () => {
  it("tags Texas Tech Country Swing as Country Swing only", async () => {
    const { db, app } = makeApp("styles");
    const res = await request(app).get("/api/venues/texas-tech-country-swing-lubbock").expect(200);
    expect(res.body.venue.styles).toEqual(["Country Swing"]);
    const list = (await request(app).get("/api/venues").expect(200)).body.venues as Venue[];
    const lindyOrEcs = list.filter((v) => v.styles.includes("Lindy Hop") || v.styles.includes("East Coast Swing"));
    expect(lindyOrEcs.map((v) => v.id)).not.toContain("texas-tech-country-swing-lubbock");
    const country = list.filter((v) => v.styles.includes("Country Swing")).map((v) => v.id);
    expect(country).toContain("texas-tech-country-swing-lubbock");
    expect(country).toHaveLength(103); // Texas Tech + 19 dance halls + GA Country Swing (Wave 4) + 8 Wave 5 + 24 Wave 6 + 4 Wave 7 + 9 Wave 8 + 4 Wave 9 + 2 Oklahoma + 2 Rhode Island
    db.close();
  });

  it("accepts Country Swing in community submissions", async () => {
    const { db, app } = makeApp("styles-submit");
    const res = await request(app)
      .post("/api/venues")
      .set("x-client-id", CLIENT)
      .send({ ...submission, name: "Country Swing Submit", styles: ["Country Swing"] })
      .expect(201);
    expect(res.body.venue.styles).toEqual(["Country Swing"]);
    db.close();
  });
});
