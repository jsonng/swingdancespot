import fs from "node:fs";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import type { SubmissionFilter, Venue } from "../shared/types";
import { normalizeState } from "../shared/states";
import { computeStats } from "../shared/stats";
import { passcodeMatches } from "./admin";
import { CONTACT_STATUSES, CONTACT_TOPICS, type ContactStatus, type ContactTopic } from "./contact";
import { createAdminScraper, type AdminScraper } from "./scraperAdmin";
import { defaultGeocoder, type Geocoder } from "./geocode";
import { LocationError, NotFoundError, type Store } from "./store";
import { CLIENT_ID_PATTERN, formatIssues, reportSchema, submitSchema, voteSchema } from "./validation";

interface AppOptions {
  store: Store;
  staticDir?: string | null;
  /** Passcode required for /api/admin/* routes. Admin routes are disabled when unset. */
  adminPasscode?: string | null;
  /**
   * Whether /api/admin/* requires the passcode. When omitted, reads REQUIRE_ADMIN_PASSCODE
   * from the environment. Default (unset / not "true"): passwordless admin access.
   * Set REQUIRE_ADMIN_PASSCODE=true before public launch to re-enable the passcode gate.
   */
  requireAdminPasscode?: boolean;
  /** Address geocoder for submissions without coordinates; null disables it. Defaults by environment. */
  geocoder?: Geocoder | null;
  /** Admin "Run Scraper" runner; defaults to the hybrid scraper writing server/scraper/last-run.json. */
  adminScraper?: AdminScraper;
}


const PUBLIC_CACHE = "public, max-age=60, stale-while-revalidate=300";

/**
 * Public reads are edge-cacheable, except per-visitor responses: /api/venues includes the
 * caller's own votes/confirmations when an x-client-id header is sent, so those stay uncached.
 */
function setPublicCache(req: Request, res: Response): void {
  res.setHeader("Cache-Control", req.get("x-client-id") ? "no-store" : PUBLIC_CACHE);
  res.setHeader("Vary", "x-client-id");
}

interface VenueQuery {
  state: string | null;
  metro: string | null;
  style: string | null;
  q: string | null;
  bounds: { south: number; west: number; north: number; east: number } | null;
}

const qs = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, 120) : null;

function normMetro(value: string): string {
  const v = value.toLowerCase().replace(/[\s–—]+/g, " ").trim();
  if (/^(dfw|dallas|fort worth|dallas[- ]fort worth|dallas\/fort worth)$/.test(v)) return "dallas-fort worth";
  return v;
}

function parseVenueQuery(query: Record<string, unknown>): VenueQuery | { error: string } {
  const rawState = qs(query.state);
  let state: string | null = null;
  if (rawState && rawState.toLowerCase() !== "all") {
    state = normalizeState(rawState);
    if (!state) return { error: "state must be a 2-letter US state code, e.g. TX or NY" };
  }
  let bounds: VenueQuery["bounds"] = null;
  const rawBounds = qs(query.bounds);
  if (rawBounds) {
    const parts = rawBounds.split(",").map((p) => Number(p.trim()));
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
      return { error: "bounds must be south,west,north,east" };
    }
    const [south, west, north, east] = parts;
    bounds = { south, west, north, east };
  }
  return { state, metro: qs(query.metro), style: qs(query.style), q: qs(query.q), bounds };
}

function filterVenues<T extends Venue>(venues: T[], query: VenueQuery): T[] {
  let out = venues;
  if (query.state) out = out.filter((v) => (v.state || "TX").toUpperCase() === query.state);
  if (query.metro) {
    const key = normMetro(query.metro);
    out = out.filter((v) => normMetro(v.metro) === key || normMetro(v.city) === key);
  }
  if (query.style) {
    const style = query.style.toLowerCase();
    out = out.filter((v) => v.styles.some((s) => s.toLowerCase() === style));
  }
  if (query.q) {
    const terms = query.q.toLowerCase().split(/\s+/).filter(Boolean);
    out = out.filter((v) => {
      const text = [v.name, v.organizer, v.city, v.metro, v.state, v.address, v.styles.join(" "), v.description ?? ""]
        .join(" | ")
        .toLowerCase();
      return terms.every((t) => text.includes(t));
    });
  }
  if (query.bounds) {
    const { south, west, north, east } = query.bounds;
    out = out.filter(
      (v) => v.lat >= south && v.lat <= north && (west <= east ? v.lng >= west && v.lng <= east : v.lng >= west || v.lng <= east),
    );
  }
  return out;
}

const SUBMISSION_FILTERS: SubmissionFilter[] = ["pending", "approved", "rejected", "all"];
const rejectSchema = z.object({ note: z.string().trim().max(500).optional().nullable() }).strict();

function readAdminPasscode(req: Request): string | null {
  const header = req.get("x-admin-passcode");
  if (header) return header;
  const auth = req.get("authorization");
  const match = auth?.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/** Fixed-window limiter keyed by client + IP; enough to stop accidental floods. */
function rateLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip}|${req.get("x-client-id") ?? ""}`;
    const now = Date.now();
    const entry = hits.get(key);
    if (!entry || entry.resetAt <= now) {
      hits.set(key, { count: 1, resetAt: now + windowMs });
      if (hits.size > 5000) {
        for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
      }
      return next();
    }
    if (entry.count >= limit) {
      res.setHeader("Retry-After", Math.ceil((entry.resetAt - now) / 1000));
      return res.status(429).json({ error: "Too many updates — take a breather and try again in a minute." });
    }
    entry.count += 1;
    next();
  };
}


const resetContactLimits = new Set<() => void>();

/** Clears every in-memory contact-form rate limit window (used by tests). */
export function resetContactRateLimits(): void {
  for (const reset of resetContactLimits) reset();
}

/** Contact form limiter keyed by IP only: max `limit` posts per window. Exported reset for tests. */
export function contactRateLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return {
    check(ip: string): boolean {
      const now = Date.now();
      const entry = hits.get(ip);
      if (!entry || entry.resetAt <= now) {
        hits.set(ip, { count: 1, resetAt: now + windowMs });
        return true;
      }
      if (entry.count >= limit) return false;
      entry.count += 1;
      return true;
    },
    retryAfter(ip: string): number {
      const entry = hits.get(ip);
      return entry ? Math.max(1, Math.ceil((entry.resetAt - Date.now()) / 1000)) : 1;
    },
    reset() {
      hits.clear();
    },
  };
}

function readClientId(req: Request): string | null {
  const value = req.get("x-client-id");
  return value && CLIENT_ID_PATTERN.test(value) ? value : null;
}

function requireClientId(req: Request, res: Response): string | null {
  const clientId = readClientId(req);
  if (!clientId) res.status(400).json({ error: "Missing or invalid x-client-id header" });
  return clientId;
}

export function createApp({
  store,
  staticDir,
  adminPasscode,
  requireAdminPasscode = process.env.REQUIRE_ADMIN_PASSCODE?.trim().toLowerCase() === "true",
  geocoder = defaultGeocoder(),
  adminScraper = createAdminScraper(),
}: AppOptions) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", true);
  app.use(express.json({ limit: "32kb" }));
  app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
    next();
  });

  const writeLimit = rateLimiter(40, 60_000);
  const submitLimit = rateLimiter(8, 60 * 60_000);

  app.get("/api/health", (_req, res) => {
    res.json({
      ok: true,
      venues: store.countByStatus("approved"),
      pendingSubmissions: store.countByStatus("pending"),
      time: new Date().toISOString(),
    });
  });

  app.get("/api/venues", (req, res) => {
    const query = parseVenueQuery(req.query as Record<string, unknown>);
    if ("error" in query) return res.status(400).json({ error: query.error });
    setPublicCache(req, res);
    const byVenue = store.bandsByVenue();
    let venues = store.listVenues(readClientId(req)).map((venue) => ({ ...venue, bands: byVenue.get(venue.id) ?? [] }));
    venues = filterVenues(venues, query);
    res.json({ venues });
  });

  app.get("/api/regions", (_req, res) => {
    res.setHeader("Cache-Control", PUBLIC_CACHE);
    res.json(store.listRegions());
  });

  // Scene rankings for /stats (approved venues + verified bands).
  app.get("/api/stats", (_req, res) => {
    res.setHeader("Cache-Control", PUBLIC_CACHE);
    const stats = computeStats(store.listVenues(null), store.listBands({ q: null, metro: null, style: null, state: null }));
    const specialEventCount = store.listSpecialEvents().length;
    res.json({ ...stats, specialEventCount });
  });

  app.get("/api/venues/:id", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const venue: Venue = store.getVenue(req.params.id as string, readClientId(req));
    res.json({ venue: { ...venue, bands: store.bandsByVenue().get(venue.id) ?? [] } });
  });

  // ---- Swing bands -------------------------------------------------------------
  const queryString = (value: unknown): string | null =>
    typeof value === "string" && value.trim() ? value.trim().slice(0, 120) : null;

  app.get("/api/bands", (req, res) => {
    res.setHeader("Cache-Control", PUBLIC_CACHE);
    res.json({
      bands: store.listBands({
        q: queryString(req.query.q),
        metro: queryString(req.query.metro),
        style: queryString(req.query.style),
        state: queryString(req.query.state),
      }),
    });
  });

  app.get("/api/events", (req, res) => {
    res.setHeader("Cache-Control", PUBLIC_CACHE);
    const rawState = queryString(req.query.state);
    const state = rawState ? normalizeState(rawState) ?? rawState.toUpperCase() : null;
    const tag = queryString(req.query.tag);
    const rawPast = queryString(req.query.includePast);
    const includePast = rawPast === "1" || rawPast === "true";
    res.json({ events: store.listSpecialEvents({ state, tag, includePast }) });
  });

  app.get("/api/bands/:id", (req, res) => {
    res.setHeader("Cache-Control", "no-store");
    const band = store.getBand(req.params.id as string);
    if (!band) return res.status(404).json({ error: `No band with id ${req.params.id}` });
    res.json({ band });
  });

  app.post("/api/venues/:id/confirm", writeLimit, (req, res) => {
    const clientId = requireClientId(req, res);
    if (!clientId) return;
    res.json(store.confirm(req.params.id as string, clientId));
  });

  app.post("/api/venues/:id/tags", writeLimit, (req, res) => {
    const clientId = requireClientId(req, res);
    if (!clientId) return;
    const parsed = voteSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Invalid tag", fields: formatIssues(parsed.error) });
    res.json(store.vote(req.params.id as string, parsed.data.kind, parsed.data.value, clientId));
  });

  app.post("/api/venues/:id/reports", writeLimit, (req, res) => {
    const clientId = requireClientId(req, res);
    if (!clientId) return;
    const parsed = reportSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: "Check the report", fields: formatIssues(parsed.error) });
    res.status(201).json(store.addReport(req.params.id as string, parsed.data, clientId));
  });

  app.post("/api/venues", writeLimit, submitLimit, async (req, res) => {
    const clientId = requireClientId(req, res);
    if (!clientId) return;
    const parsed = submitSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: "A few fields need attention", fields: formatIssues(parsed.error) });
    }
    let input = parsed.data;
    // No manual pin any more: look the street address up, falling back to the city center.
    if (geocoder && (input.lat == null || input.lng == null)) {
      const hit = await geocoder(input.address, input.city, input.state ?? "TX").catch(() => null);
      if (hit) input = { ...input, lat: hit.lat, lng: hit.lng };
    }
    res.status(201).json({ venue: store.addSubmission(input, clientId) });
  });


  // ---- Contact form -----------------------------------------------------------
  const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const contactLimit = contactRateLimiter(5, 15 * 60_000);
  resetContactLimits.add(contactLimit.reset);

  app.post("/api/contact", (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    // Honeypot: bots that fill the hidden field get a fake success and nothing is stored.
    // Any non-empty value counts, whatever its type (strings, arrays, numbers, objects, booleans).
    const honeypot = body.website;
    if (honeypot !== undefined && honeypot !== null && !(typeof honeypot === "string" && honeypot.trim() === "")) {
      return res.status(201).json({ id: null, ok: true });
    }
    if (!contactLimit.check(req.ip ?? "unknown")) {
      res.setHeader("Retry-After", String(contactLimit.retryAfter(req.ip ?? "unknown")));
      return res
        .status(429)
        .json({ error: "You've sent several messages recently — please try again in a little while." });
    }
    const fields: Record<string, string> = {};
    const name = typeof body.name === "string" ? body.name.trim() : "";
    const email = typeof body.email === "string" ? body.email.trim() : "";
    const message = typeof body.message === "string" ? body.message.trim() : "";
    if (!name) fields.name = "Please add your name";
    else if (name.length > 100) fields.name = "Name must be 100 characters or fewer";
    if (!email) fields.email = "Please add your email so we can reply";
    else if (email.length > 160 || !EMAIL_PATTERN.test(email)) fields.email = "That doesn't look like an email address";
    if (message.length < 5) fields.message = "Please write at least 5 characters";
    else if (message.length > 2000) fields.message = "Message must be 2,000 characters or fewer";
    if (Object.keys(fields).length) {
      return res.status(400).json({ error: "A few fields need attention", fields });
    }
    const rawTopic = typeof body.topic === "string" ? body.topic.trim() : "";
    const topic: ContactTopic = (CONTACT_TOPICS as readonly string[]).includes(rawTopic)
      ? (rawTopic as ContactTopic)
      : "general";
    const saved = store.contact.add({ name, email, topic, message });
    res.status(201).json({ id: saved.id, ok: true });
  });

  // ---- Admin moderation queue -------------------------------------------------
  const adminLimit = rateLimiter(20, 60_000);
  // Public (never reveals the passcode): lets the admin UI decide whether to show the passcode prompt.
  const adminStatus = (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    const authenticated =
      !requireAdminPasscode || Boolean(adminPasscode && passcodeMatches(readAdminPasscode(req), adminPasscode));
    res.json({ ok: authenticated, authenticated, passcodeRequired: requireAdminPasscode });
  };
  app.get("/api/admin/status", adminStatus);
  app.get("/api/admin/auth", adminStatus);

  app.use("/api/admin", (req, res, next) => {
    res.setHeader("Cache-Control", "no-store");
    if (!requireAdminPasscode) return next();
    if (!adminPasscode || !passcodeMatches(readAdminPasscode(req), adminPasscode)) {
      return adminLimit(req, res, () => {
        res.status(401).json({ error: "Admin passcode required" });
      });
    }
    next();
  });

  // Alias kept for clients/checks that call /api/admin/venues; same data as submissions.
  app.get(["/api/admin/submissions", "/api/admin/venues"], (req, res) => {
    const raw = typeof req.query.status === "string" ? req.query.status : "pending";
    if (!SUBMISSION_FILTERS.includes(raw as SubmissionFilter)) {
      return res.status(400).json({ error: "status must be one of pending, approved, rejected, all" });
    }
    res.json(store.listSubmissions(raw as SubmissionFilter));
  });

  app.post("/api/admin/submissions/:id/approve", (_req, res) => {
    res.json({ submission: store.approveSubmission(_req.params.id as string) });
  });

  app.post("/api/admin/submissions/:id/reject", (req, res) => {
    const parsed = rejectSchema.safeParse(req.body ?? {});
    if (!parsed.success) return res.status(400).json({ error: "Check the note", fields: formatIssues(parsed.error) });
    const note = parsed.data.note ? parsed.data.note : null;
    res.json({ submission: store.rejectSubmission(req.params.id as string, note) });
  });

  app.get("/api/admin/reports", (_req, res) => {
    res.json({ reports: store.listRecentReports() });
  });


  // ---- Admin contact inbox ------------------------------------------------------
  const contactStatusSchema = z
    .object({ status: z.enum(["unread", "read", "resolved"]) })
    .strict();

  app.get("/api/admin/contact", (req, res) => {
    const raw = typeof req.query.status === "string" ? req.query.status : "all";
    if (raw !== "all" && !(CONTACT_STATUSES as readonly string[]).includes(raw)) {
      return res.status(400).json({ error: "status must be one of unread, read, resolved, all" });
    }
    res.json({ messages: store.contact.list(raw as ContactStatus | "all"), counts: store.contact.counts() });
  });

  app.patch("/api/admin/contact/:id", (req, res) => {
    const parsed = contactStatusSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: "status must be one of unread, read, resolved", fields: formatIssues(parsed.error) });
    }
    const message = store.contact.setStatus(req.params.id as string, parsed.data.status);
    if (!message) return res.status(404).json({ error: "Message not found" });
    res.json({ message, counts: store.contact.counts() });
  });

  app.delete("/api/admin/contact/:id", (req, res) => {
    if (!store.contact.delete(req.params.id as string)) return res.status(404).json({ error: "Message not found" });
    res.json({ ok: true, counts: store.contact.counts() });
  });

  // ---- Admin hybrid venue scraper ---------------------------------------------
  const scrapeSchema = z
    .object({
      limit: z.union([z.number().int().min(0).max(500), z.literal("all")]).optional(),
      maxAiCalls: z.number().int().min(0).max(50).optional(),
      allowAiFallback: z.boolean().optional(),
    })
    .strict();

  app.get("/api/admin/scrape/last", (_req, res) => {
    res.json({ run: adminScraper.lastRun(), running: adminScraper.isRunning() });
  });

  app.post("/api/admin/scrape", async (req, res) => {
    const parsed = scrapeSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: "Check the scraper options", fields: formatIssues(parsed.error) });
    }
    if (adminScraper.isRunning()) {
      return res.status(409).json({ error: "A scraper run is already in progress — try again when it finishes." });
    }
    const run = await adminScraper.tryRun(store.listVenues(null), parsed.data);
    if (!run) {
      return res.status(409).json({ error: "A scraper run is already in progress — try again when it finishes." });
    }
    res.json({ ranAt: run.ranAt, summary: run.summary, results: run.results, run });
  });

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  if (staticDir && fs.existsSync(path.join(staticDir, "index.html"))) {
    const indexHtml = path.join(staticDir, "index.html");
    app.use(
      "/assets",
      express.static(path.join(staticDir, "assets"), { immutable: true, maxAge: "1y", fallthrough: false }),
    );
    // PWA files: always revalidate the service worker so updates roll out promptly,
    // and serve the manifest with its proper media type.
    app.get("/sw.js", (_req, res, next) => {
      const file = path.join(staticDir, "sw.js");
      if (!fs.existsSync(file)) return next();
      res.setHeader("Cache-Control", "no-cache");
      res.type("application/javascript");
      res.sendFile(file);
    });
    app.get("/manifest.webmanifest", (_req, res, next) => {
      const file = path.join(staticDir, "manifest.webmanifest");
      if (!fs.existsSync(file)) return next();
      res.setHeader("Cache-Control", "no-cache");
      res.type("application/manifest+json");
      res.sendFile(file);
    });
    app.use(express.static(staticDir, { index: false, maxAge: "1h" }));
    app.use((req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(indexHtml);
    });
  }

  app.use((error: unknown, _req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) return next(error);
    if (error instanceof NotFoundError) return res.status(404).json({ error: error.message });
    if (error instanceof LocationError) {
      return res.status(400).json({ error: error.message, fields: { lat: error.message } });
    }
    const status = (error as { status?: number; type?: string }).status;
    if (status === 404) {
      return res.status(404).json({ error: "Not found" });
    }
    if (status && status >= 400 && status < 500) {
      return res.status(status).json({ error: "Malformed request" });
    }
    console.error(error);
    res.status(500).json({ error: "Something went wrong on our side." });
  });

  return app;
}
