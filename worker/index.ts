import { eventIcs } from "./event-calendar";
import type { D1Database, ExecutionContext } from "@cloudflare/workers-types";
/**
 * Cloudflare Workers entrypoint for SwingDanceSpot (https://swingdancespot.com).
 * Serves the full /api/* backend on Cloudflare D1, server-rendered SEO pages
 * (/states, /states/:slug, /cities/:slug), /sitemap.xml, /robots.txt, and
 * delegates static assets & SPA routes to the ASSETS binding.
 */
import { Hono, type Context } from "hono";
import { z } from "zod";
import { isUsStateCode, normalizeState } from "../shared/states";
import { computeStats } from "../shared/stats";
import type { SubmissionFilter, Venue } from "../shared/types";
import { nominatimGeocode, type Geocoder } from "../server/geocode";
import { getSceneViews, recordSceneView, resolveViewTarget } from "./views";
import type { Band, SpecialEvent } from "../shared/types";
import { CLIENT_ID_PATTERN, formatIssues, reportSchema, submitSchema, voteSchema } from "../server/validation";
import {
  CONTACT_STATUSES,
  CONTACT_TOPICS,
  createD1Store,
  listSpecialEvents,
  LocationError,
  NotFoundError,
  type ContactStatus,
  type ContactTopic,
} from "./db";
import {
  groupDirectory,
  injectSpaSeoHtml,
  spaSeoCountsFromDirectory,
  type SpaSeoCounts,
  renderCityPageHtml,
  renderEventsPageHtml,
  renderNotFoundHtml,
  renderRobotsTxt,
  renderEventDetailHtml,
  isSpecialEventPast,
  renderSitemapXmlFromLocations,
  renderStatePageHtml,
  renderStatesIndexFromCounts,
  SITE_ORIGIN,
  stateCodeFromCitySlug,
  stateCodeFromSlug,
  stateSlugFromCode,
} from "./seo";

export interface WorkerEnv {
  DB: D1Database;
  ASSETS?: { fetch(request: Request): Promise<Response> };
  ADMIN_PASSCODE?: string;
  REQUIRE_ADMIN_PASSCODE?: string;
  SWINGMAP_DISABLE_GEOCODE?: string;
}

const PUBLIC_CACHE = "public, max-age=60, s-maxage=300, stale-while-revalidate=300";
const SEO_CACHE = "public, max-age=300, s-maxage=600, stale-while-revalidate=3600";
const SITEMAP_CACHE = "public, max-age=3600, s-maxage=3600";

function getEdgeCache(): Cache | null {
  try {
    if (typeof caches !== "undefined" && "default" in caches) {
      return (caches as unknown as { default: Cache }).default;
    }
  } catch {
    // Not in Cloudflare Workers runtime (e.g., Vitest)
  }
  return null;
}

async function withEdgeCache(
  c: Context<{ Bindings: WorkerEnv }>,
  cacheControl: string,
  compute: () => Promise<Response>,
): Promise<Response> {
  const edgeCache = getEdgeCache();
  const cacheKey = edgeCache ? new Request(c.req.url, { method: "GET" }) : null;

  if (edgeCache && cacheKey) {
    const cached = await edgeCache.match(cacheKey);
    if (cached) return cached;
  }

  const res = await compute();
  if (res.status === 200) {
    const headers = new Headers(res.headers);
    headers.set("Cache-Control", cacheControl);
    headers.set("X-Content-Type-Options", "nosniff");
    headers.set("Referrer-Policy", "strict-origin-when-cross-origin");
    const cacheable = new Response(res.body, {
      status: res.status,
      statusText: res.statusText,
      headers,
    });
    if (edgeCache && cacheKey) {
      try {
        c.executionCtx.waitUntil(edgeCache.put(cacheKey, cacheable.clone()));
      } catch {
        // executionCtx unavailable in unit tests
      }
    }
    return cacheable;
  }
  return res;
}
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const SUBMISSION_FILTERS: SubmissionFilter[] = ["pending", "approved", "rejected", "all"];
const rejectSchema = z.object({ note: z.string().trim().max(500).optional().nullable() }).strict();
const contactStatusSchema = z.object({ status: z.enum(["unread", "read", "resolved"]) }).strict();

interface VenueQuery {
  state: string | null;
  metro: string | null;
  style: string | null;
  q: string | null;
  bounds: { south: number; west: number; north: number; east: number } | null;
}

const qs = (value: string | undefined): string | null =>
  typeof value === "string" && value.trim() ? value.trim().slice(0, 120) : null;

function normMetro(value: string): string {
  const v = value.toLowerCase().replace(/[\s–—]+/g, " ").trim();
  if (/^(dfw|dallas|fort worth|dallas[- ]fort worth|dallas\/fort worth)$/.test(v)) return "dallas-fort worth";
  return v;
}

function parseVenueQuery(c: Context): VenueQuery | { error: string } {
  const rawState = qs(c.req.query("state"));
  let state: string | null = null;
  if (rawState && rawState.toLowerCase() !== "all") {
    state = normalizeState(rawState);
    if (!state) return { error: "state must be a 2-letter US state code, e.g. TX or NY" };
  }
  let bounds: VenueQuery["bounds"] = null;
  const rawBounds = qs(c.req.query("bounds"));
  if (rawBounds) {
    const parts = rawBounds.split(",").map((p) => Number(p.trim()));
    if (parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) {
      return { error: "bounds must be south,west,north,east" };
    }
    const [south, west, north, east] = parts;
    bounds = { south, west, north, east };
  }
  return {
    state,
    metro: qs(c.req.query("metro")),
    style: qs(c.req.query("style")),
    q: qs(c.req.query("q")),
    bounds,
  };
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
      (v) =>
        v.lat >= south &&
        v.lat <= north &&
        (west <= east ? v.lng >= west && v.lng <= east : v.lng >= west || v.lng <= east),
    );
  }
  return out;
}

/** Constant-time string comparison using Web APIs (no Node crypto required). */
function passcodeMatches(provided: string | null, expected: string): boolean {
  if (!provided || !expected) return false;
  const enc = new TextEncoder();
  const a = enc.encode(provided);
  const b = enc.encode(expected);
  const len = Math.max(a.length, b.length);
  let diff = a.length ^ b.length;
  for (let i = 0; i < len; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

function readAdminPasscode(c: Context): string | null {
  const header = c.req.header("x-admin-passcode");
  if (header) return header;
  const auth = c.req.header("authorization");
  const match = auth?.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

function readClientId(c: Context): string | null {
  const value = c.req.header("x-client-id");
  return value && CLIENT_ID_PATTERN.test(value) ? value : null;
}

function clientIp(c: Context): string {
  return c.req.header("cf-connecting-ip") || c.req.header("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

function createWindowLimiter(limit: number, windowMs: number) {
  const hits = new Map<string, { count: number; resetAt: number }>();
  return {
    check(key: string): { ok: true } | { ok: false; retryAfter: number } {
      const now = Date.now();
      const entry = hits.get(key);
      if (!entry || entry.resetAt <= now) {
        hits.set(key, { count: 1, resetAt: now + windowMs });
        if (hits.size > 5000) {
          for (const [k, v] of hits) if (v.resetAt <= now) hits.delete(k);
        }
        return { ok: true };
      }
      if (entry.count >= limit) {
        return { ok: false, retryAfter: Math.max(1, Math.ceil((entry.resetAt - now) / 1000)) };
      }
      entry.count += 1;
      return { ok: true };
    },
  };
}

async function parseJsonBody(c: Context): Promise<{ ok: true; data: unknown } | { ok: false }> {
  try {
    const text = await c.req.text();
    if (text.length > 32 * 1024) return { ok: false };
    if (!text.trim()) return { ok: true, data: {} };
    return { ok: true, data: JSON.parse(text) };
  } catch {
    return { ok: false };
  }
}


/**
 * Record a state/city view without adding latency: runs in ctx.waitUntil on Cloudflare.
 * Never throws into the response path.
 */
function scheduleSceneView(
  c: Context<{ Bindings: WorkerEnv }>,
  type: "state" | "city",
  key: string,
): void | Promise<void> {
  if (c.req.method !== "GET") return;
  const task = recordSceneView(
    c.env.DB,
    { type, key },
    { userAgent: c.req.header("user-agent") ?? null, ip: clientIp(c) },
  ).catch(() => false);
  try {
    c.executionCtx.waitUntil(task);
  } catch {
    // executionCtx unavailable (unit tests): finish inline so results are deterministic.
    return task.then(() => undefined);
  }
}

async function getSpecialEventById(db: D1Database, id: string): Promise<SpecialEvent | null> {
  const row = await db.prepare("SELECT data FROM special_events WHERE id = ?").bind(id).first<{ data: string }>();
  return row ? (JSON.parse(row.data) as SpecialEvent) : null;
}

async function listAllSpecialEventIds(db: D1Database): Promise<string[]> {
  try {
    const res = await db.prepare("SELECT id FROM special_events ORDER BY date ASC, id ASC").all<{ id: string }>();
    return res.results.map((r) => r.id);
  } catch {
    return [];
  }
}

export interface WorkerAppOptions {
  geocoder?: Geocoder | null;
}


/**
 * The static assets were uploaded without a Content-Type, so Workers Assets serves
 * them with no Content-Type header (browsers then show HTML source as plain text).
 * Restore the correct type from the file extension; extension-less SPA routes
 * (/, /stats, /admin, ...) are served index.html.
 */
const ASSET_CONTENT_TYPES: Record<string, string> = {
  html: "text/html; charset=utf-8",
  htm: "text/html; charset=utf-8",
  js: "text/javascript; charset=utf-8",
  mjs: "text/javascript; charset=utf-8",
  css: "text/css; charset=utf-8",
  json: "application/json",
  map: "application/json",
  webmanifest: "application/manifest+json",
  txt: "text/plain; charset=utf-8",
  xml: "application/xml; charset=utf-8",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  woff: "font/woff",
  woff2: "font/woff2",
  ttf: "font/ttf",
  wasm: "application/wasm",
};

export function withAssetContentType(response: Response, pathname: string): Response {
  const existing = response.headers.get("Content-Type");
  const lastForExt = pathname.split("/").pop() ?? "";
  const extForJs = lastForExt.includes(".") ? lastForExt.slice(lastForExt.lastIndexOf(".") + 1).toLowerCase() : "";
  const isScript = extForJs === "js" || extForJs === "mjs";
  // Workers Assets serves scripts as application/javascript; normalise them to text/javascript.
  if (existing && !/^text\/plain\b/i.test(existing) && !(isScript && /^application\/(javascript|x-javascript)\b/i.test(existing))) return response;
  if (response.status === 304 || response.status === 101) return response;
  const last = pathname.split("/").pop() ?? "";
  const dot = last.lastIndexOf(".");
  const ext = dot > 0 ? last.slice(dot + 1).toLowerCase() : "";
  let type: string | undefined;
  if (ext) {
    type = ASSET_CONTENT_TYPES[ext];
    // Unknown extension: leave untouched.
    if (!type) return response;
  } else if (response.ok) {
    type = "text/html; charset=utf-8";
  }
  if (!type) return response;
  const headers = new Headers(response.headers);
  headers.set("Content-Type", type);
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

/** Client-side app routes (React SPA) that are not files in the assets directory. */
const SPA_ROUTES = new Set(["/admin", "/bands"]);

/** Paths that look like static files (have an extension or live under /assets/). */
function looksLikeStaticAsset(pathname: string): boolean {
  if (pathname.startsWith("/assets/")) return true;
  const last = pathname.split("/").pop() ?? "";
  return /\.[a-z0-9]{1,8}$/i.test(last);
}

export function createWorkerApp(options: WorkerAppOptions = {}) {
  const app = new Hono<{ Bindings: WorkerEnv }>();

  const writeLimiter = createWindowLimiter(40, 60_000);
  const submitLimiter = createWindowLimiter(8, 60 * 60_000);
  const contactLimiter = createWindowLimiter(5, 15 * 60_000);
  const adminLimiter = createWindowLimiter(20, 60_000);

  // 301 redirect www.swingdancespot.com & http://swingdancespot.com -> https://swingdancespot.com + trailing slashes + security headers
  app.use("*", async (c, next) => {
    const url = new URL(c.req.url);
    const host = url.hostname.toLowerCase();
    if (host === "www.swingdancespot.com" || (host === "swingdancespot.com" && url.protocol === "http:")) {
      const target = `${SITE_ORIGIN}${url.pathname}${url.search}`;
      return c.redirect(target, 301);
    }
    // Any non-root path with trailing slash(es) -> 301 to the slash-free path (query preserved).
    if (url.pathname.length > 1 && url.pathname.endsWith("/")) {
      const cleanPath = url.pathname.replace(/\/+$/, "") || "/";
      // /cities/ historically redirects straight to the states directory.
      if (cleanPath === "/cities") return c.redirect(`/states${url.search}`, 301);
      return c.redirect(`${cleanPath}${url.search}`, 301);
    }
    await next();
    c.header("X-Content-Type-Options", "nosniff");
    c.header("Referrer-Policy", "strict-origin-when-cross-origin");
  });

  // ---- SEO: robots.txt, sitemap.xml, /states, /states/:slug, /cities/:slug ----

  app.get("/robots.txt", (c) => {
    return withEdgeCache(c, SITEMAP_CACHE, async () =>
      c.text(renderRobotsTxt(), 200, { "Content-Type": "text/plain; charset=utf-8" }),
    );
  });

  app.get("/sitemap.xml", async (c) => {
    return withEdgeCache(c, SITEMAP_CACHE, async () => {
      const store = createD1Store(c.env.DB);
      const [locations, eventIds] = await Promise.all([
        store.listSitemapLocations(),
        listAllSpecialEventIds(c.env.DB),
      ]);
      return c.body(renderSitemapXmlFromLocations(locations, eventIds), 200, {
        "Content-Type": "application/xml; charset=utf-8",
      });
    });
  });

  app.get("/events", async (c) => {
    return withEdgeCache(c, SEO_CACHE, async () => {
      const store = createD1Store(c.env.DB);
      const [events, bands] = await Promise.all([store.listSpecialEvents(), store.listPerformerBands()]);
      return c.html(renderEventsPageHtml(events, bands), 200);
    });
  });

  app.get("/events/", (c) => c.redirect("/events", 301));

  // Individual special event pages. Past events stay live (HTTP 200) with a
  // "This event took place on [date]" banner linking to the city/state guides and venue.
  app.get("/events/:eventId", async (c) => {
    const rawId = c.req.param("eventId").trim();
    if (c.req.param("eventId").endsWith("/") || rawId !== rawId.toLowerCase()) {
      return c.redirect(`/events/${encodeURIComponent(rawId.replace(/\/+$/, "").toLowerCase())}`, 301);
    }
    if (!/^[a-z0-9][a-z0-9._-]{0,160}$/.test(rawId)) {
      return c.html(renderNotFoundHtml("Event Not Found", "We couldn't find that special event."), 404);
    }
    return withEdgeCache(c, SEO_CACHE, async () => {
      if (rawId.endsWith(".ics")) {
        const calendarEvent = await getSpecialEventById(c.env.DB, rawId.slice(0, -4));
        const ics = calendarEvent ? eventIcs(calendarEvent) : null;
        if (!calendarEvent || !ics) return c.text("Event not found", 404);
        return new Response(ics, {
          status: 200,
          headers: {
            "Content-Type": "text/calendar; charset=utf-8",
            "Content-Disposition": 'inline; filename="' + calendarEvent.id.replace(/[^a-z0-9._-]/gi, "") + '.ics"',
          },
        });
      }
      const event = await getSpecialEventById(c.env.DB, rawId);
      if (!event) {
        return c.html(
          renderNotFoundHtml("Event Not Found", "We couldn't find that special event. See upcoming special events instead."),
          404,
        );
      }
      const otherEventsPromise = listSpecialEvents(c.env.DB).catch(() => [] as SpecialEvent[]);
      let venue: { id: string; name: string; city: string; state: string } | null = null;
      if (event.venueId) {
        try {
          const v = await createD1Store(c.env.DB).getVenue(event.venueId, null);
          venue = { id: v.id, name: v.name, city: v.city, state: (v.state || event.state || "TX").toUpperCase() };
        } catch {
          venue = null;
        }
      }
      let bands: Band[] | undefined;
      if (event.liveBand) {
        try {
          bands = await createD1Store(c.env.DB).listPerformerBands();
        } catch {
          // Performer URLs are optional; still render the event.
          bands = undefined;
        }
      }
      const otherEvents = await otherEventsPromise;
      return c.html(renderEventDetailHtml(event, { past: isSpecialEventPast(event), venue, bands, otherEvents }), 200);
    });
  });

  app.get("/states", async (c) => {
    return withEdgeCache(c, SEO_CACHE, async () => {
      const store = createD1Store(c.env.DB);
      const counts = await store.listStatesDirectoryCounts();
      return c.html(renderStatesIndexFromCounts(counts), 200);
    });
  });

  app.get("/states/", (c) => c.redirect("/states", 301));

  app.get("/states/:stateSlug", async (c) => {
    const rawSlug = c.req.param("stateSlug").trim();
    // 2-letter code redirect (e.g. /states/tx -> 301 /states/texas)
    if (/^[A-Za-z]{2}$/.test(rawSlug) && isUsStateCode(rawSlug)) {
      const canonicalSlug = stateSlugFromCode(rawSlug);
      return c.redirect(`/states/${canonicalSlug}`, 301);
    }
    const code = stateCodeFromSlug(rawSlug);
    if (!code) {
      return c.html(
        renderNotFoundHtml("State Not Found", "We couldn't find that US state in our swing dancing directory."),
        404,
      );
    }
    // Normalize uppercase full-name slugs to lowercase canonical URL
    const canonicalSlug = stateSlugFromCode(code);
    if (rawSlug !== canonicalSlug) {
      return c.redirect(`/states/${canonicalSlug}`, 301);
    }

    return withEdgeCache(c, SEO_CACHE, async () => {
      const store = createD1Store(c.env.DB);
      const [venues, bands] = await Promise.all([
        store.listVenuesByStateLight(code),
        store.listBands({ state: code }),
      ]);
      const { stateMap } = groupDirectory(venues, bands);
      const state = stateMap.get(code);
      if (!state) {
        return c.html(
          renderNotFoundHtml(
            "No Verified Venues Yet",
            "We haven't added verified swing dancing venues for this state yet. Explore our active states below.",
          ),
          404,
        );
      }
      const extraVenues = await store.listCrossStateGigVenues(code, bands, venues);
      return c.html(renderStatePageHtml(state, { extraVenues }), 200);
    }).then(async (res) => {
      if (res.status === 200) await scheduleSceneView(c, "state", code);
      return res;
    });
  });

  app.get("/cities", (c) => c.redirect("/states", 301));
  app.get("/cities/", (c) => c.redirect("/states", 301));

  app.get("/cities/:citySlug", async (c) => {
    const rawSlug = c.req.param("citySlug").trim().toLowerCase();
    if (c.req.param("citySlug") !== rawSlug) {
      return c.redirect(`/cities/${rawSlug}`, 301);
    }
    const stateCode = stateCodeFromCitySlug(rawSlug);
    if (!stateCode) {
      return c.html(
        renderNotFoundHtml("City Not Found", "We couldn't find verified swing dancing venues for that city yet."),
        404,
      );
    }

    return withEdgeCache(c, SEO_CACHE, async () => {
      const store = createD1Store(c.env.DB);
      const [venues, bands] = await Promise.all([
        store.listVenuesByStateLight(stateCode),
        store.listBands({ state: stateCode }),
      ]);
      const { cityMap, stateMap } = groupDirectory(venues, bands);
      const city = cityMap.get(rawSlug);
      if (!city) {
        return c.html(
          renderNotFoundHtml("City Not Found", "We couldn't find verified swing dancing venues for that city yet."),
          404,
        );
      }
      const state = stateMap.get(city.state)!;
      const [extraVenues, specialEvents] = await Promise.all([
        store.listCrossStateGigVenues(stateCode, bands, venues),
        store.listSpecialEvents({ state: stateCode }),
      ]);
      return c.html(renderCityPageHtml(city, state, { extraVenues, specialEvents }), 200);
    }).then(async (res) => {
      if (res.status === 200) await scheduleSceneView(c, "city", rawSlug);
      return res;
    });
  });

  // ---- API: Public reads -----------------------------------------------------

  app.get("/api/health", async (c) => {
    const store = createD1Store(c.env.DB);
    const [venues, pendingSubmissions] = await Promise.all([
      store.countByStatus("approved"),
      store.countByStatus("pending"),
    ]);
    return c.json({
      ok: true,
      venues,
      pendingSubmissions,
      time: new Date().toISOString(),
    });
  });

  app.get("/api/venues", async (c) => {
    const query = parseVenueQuery(c);
    if ("error" in query) return c.json({ error: query.error }, 400);
    const hasClientId = Boolean(c.req.header("x-client-id"));
    if (hasClientId) {
      c.header("Cache-Control", "no-store");
      c.header("Vary", "x-client-id");
      const store = createD1Store(c.env.DB);
      const [rawVenues, byVenue] = await Promise.all([
        store.listVenues(readClientId(c), query.state),
        store.bandsByVenue(query.state),
      ]);
      let venues = rawVenues.map((venue) => ({ ...venue, bands: byVenue.get(venue.id) ?? [] }));
      venues = filterVenues(venues, query);
      return c.json({ venues });
    }

    return withEdgeCache(c, PUBLIC_CACHE, async () => {
      const store = createD1Store(c.env.DB);
      const [rawVenues, byVenue] = await Promise.all([
        store.listVenues(null, query.state),
        store.bandsByVenue(query.state),
      ]);
      let venues = rawVenues.map((venue) => ({ ...venue, bands: byVenue.get(venue.id) ?? [] }));
      venues = filterVenues(venues, query);
      const res = c.json({ venues });
      res.headers.set("Vary", "x-client-id");
      return res;
    });
  });

  app.get("/api/regions", async (c) => {
    return withEdgeCache(c, PUBLIC_CACHE, async () => {
      const store = createD1Store(c.env.DB);
      return c.json(await store.listRegions());
    });
  });

  app.get("/api/stats", async (c) => {
    return withEdgeCache(c, PUBLIC_CACHE, async () => {
      const store = createD1Store(c.env.DB);
      const [{ venues, bands }, events] = await Promise.all([
        store.listStatsInputs(),
        store.listSpecialEvents(),
      ]);
      return c.json({ ...computeStats(venues, bands), specialEventCount: events.length });
    });
  });

  // 30-day state & city views (display only on /stats; not used in ranking).
  app.get("/api/stats/views", async (c) => {
    c.header("Cache-Control", "no-store");
    try {
      return c.json(await getSceneViews(c.env.DB));
    } catch {
      return c.json({ windowDays: 30, since: "", states: [], cities: [], totalStateViews: 0, totalCityViews: 0 });
    }
  });

  // Lightweight beacon from main-map state / city filter selections.
  app.post("/api/stats/view", async (c) => {
    c.header("Cache-Control", "no-store");
    const parsed = await parseJsonBody(c);
    if (!parsed.ok || !parsed.data || typeof parsed.data !== "object") {
      return c.json({ error: "Invalid body" }, 400);
    }
    const body = parsed.data as { type?: unknown; key?: unknown };
    let target: { type: "state" | "city"; key: string } | null = null;
    try {
      target = await resolveViewTarget(c.env.DB, body.type, body.key);
    } catch {
      target = null;
    }
    if (!target) return c.json({ error: "Unknown state or city" }, 400);
    const ua = c.req.header("user-agent") ?? null;
    const ip = clientIp(c);
    const task = recordSceneView(c.env.DB, target, { userAgent: ua, ip }).catch(() => false);
    try {
      c.executionCtx.waitUntil(task);
    } catch {
      await task;
    }
    return c.json({ ok: true }, 202);
  });

  app.get("/api/venues/:id", async (c) => {
    c.header("Cache-Control", "no-store");
    const store = createD1Store(c.env.DB);
    const id = c.req.param("id");
    const [venue, byVenue] = await Promise.all([store.getVenue(id, readClientId(c)), store.bandsByVenue()]);
    return c.json({ venue: { ...venue, bands: byVenue.get(venue.id) ?? [] } });
  });

  app.get("/api/bands", async (c) => {
    return withEdgeCache(c, PUBLIC_CACHE, async () => {
      const store = createD1Store(c.env.DB);
      const bands = await store.listBands({
        q: qs(c.req.query("q")),
        metro: qs(c.req.query("metro")),
        style: qs(c.req.query("style")),
        state: qs(c.req.query("state")),
      });
      return c.json({ bands });
    });
  });

  app.get("/api/events", async (c) => {
    return withEdgeCache(c, PUBLIC_CACHE, async () => {
      const store = createD1Store(c.env.DB);
      const rawState = qs(c.req.query("state"));
      const state = rawState ? normalizeState(rawState) ?? rawState.toUpperCase() : null;
      const tag = qs(c.req.query("tag"));
      const rawPast = qs(c.req.query("includePast"));
      const includePast = rawPast === "1" || rawPast === "true";
      const events = await store.listSpecialEvents({ state, tag, includePast });
      return c.json({ events });
    });
  });

  app.get("/api/bands/:id", async (c) => {
    c.header("Cache-Control", "no-store");
    const store = createD1Store(c.env.DB);
    const id = c.req.param("id");
    const band = await store.getBand(id);
    if (!band) return c.json({ error: `No band with id ${id}` }, 404);
    return c.json({ band });
  });

  // ---- API: Community writes -------------------------------------------------

  function checkWriteLimit(c: Context) {
    const key = `${clientIp(c)}|${c.req.header("x-client-id") ?? ""}`;
    const check = writeLimiter.check(key);
    if (!check.ok) {
      c.header("Retry-After", String(check.retryAfter));
      return c.json({ error: "Too many updates — take a breather and try again in a minute." }, 429);
    }
    return null;
  }

  app.post("/api/venues/:id/confirm", async (c) => {
    const limited = checkWriteLimit(c);
    if (limited) return limited;
    const clientId = readClientId(c);
    if (!clientId) return c.json({ error: "Missing or invalid x-client-id header" }, 400);
    const store = createD1Store(c.env.DB);
    return c.json(await store.confirm(c.req.param("id"), clientId));
  });

  app.post("/api/venues/:id/tags", async (c) => {
    const limited = checkWriteLimit(c);
    if (limited) return limited;
    const clientId = readClientId(c);
    if (!clientId) return c.json({ error: "Missing or invalid x-client-id header" }, 400);
    const body = await parseJsonBody(c);
    if (!body.ok) return c.json({ error: "Malformed request" }, 400);
    const parsed = voteSchema.safeParse(body.data);
    if (!parsed.success) return c.json({ error: "Invalid tag", fields: formatIssues(parsed.error) }, 400);
    const store = createD1Store(c.env.DB);
    return c.json(await store.vote(c.req.param("id"), parsed.data.kind, parsed.data.value, clientId));
  });

  app.post("/api/venues/:id/reports", async (c) => {
    const limited = checkWriteLimit(c);
    if (limited) return limited;
    const clientId = readClientId(c);
    if (!clientId) return c.json({ error: "Missing or invalid x-client-id header" }, 400);
    const body = await parseJsonBody(c);
    if (!body.ok) return c.json({ error: "Malformed request" }, 400);
    const parsed = reportSchema.safeParse(body.data);
    if (!parsed.success) return c.json({ error: "Check the report", fields: formatIssues(parsed.error) }, 400);
    const store = createD1Store(c.env.DB);
    return c.json(await store.addReport(c.req.param("id"), parsed.data, clientId), 201);
  });

  app.post("/api/venues", async (c) => {
    const limited = checkWriteLimit(c);
    if (limited) return limited;
    const submitKey = `${clientIp(c)}|${c.req.header("x-client-id") ?? ""}`;
    const submitCheck = submitLimiter.check(submitKey);
    if (!submitCheck.ok) {
      c.header("Retry-After", String(submitCheck.retryAfter));
      return c.json({ error: "Too many updates — take a breather and try again in a minute." }, 429);
    }
    const clientId = readClientId(c);
    if (!clientId) return c.json({ error: "Missing or invalid x-client-id header" }, 400);
    const body = await parseJsonBody(c);
    if (!body.ok) return c.json({ error: "Malformed request" }, 400);
    const parsed = submitSchema.safeParse(body.data);
    if (!parsed.success) {
      return c.json({ error: "A few fields need attention", fields: formatIssues(parsed.error) }, 400);
    }
    let input = parsed.data;
    const geocoder =
      options.geocoder !== undefined
        ? options.geocoder
        : c.env.SWINGMAP_DISABLE_GEOCODE === "1"
          ? null
          : nominatimGeocode;
    if (geocoder && (input.lat == null || input.lng == null)) {
      const hit = await geocoder(input.address, input.city, input.state ?? "TX").catch(() => null);
      if (hit) input = { ...input, lat: hit.lat, lng: hit.lng };
    }
    const store = createD1Store(c.env.DB);
    return c.json({ venue: await store.addSubmission(input, clientId) }, 201);
  });

  // ---- API: Contact form -----------------------------------------------------

  app.post("/api/contact", async (c) => {
    const parsedBody = await parseJsonBody(c);
    if (!parsedBody.ok) return c.json({ error: "Malformed request" }, 400);
    const body = ((parsedBody.data ?? {}) as Record<string, unknown>);
    const honeypot = body.website;
    if (honeypot !== undefined && honeypot !== null && !(typeof honeypot === "string" && honeypot.trim() === "")) {
      return c.json({ id: null, ok: true }, 201);
    }
    const check = contactLimiter.check(clientIp(c));
    if (!check.ok) {
      c.header("Retry-After", String(check.retryAfter));
      return c.json({ error: "You've sent several messages recently — please try again in a little while." }, 429);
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
      return c.json({ error: "A few fields need attention", fields }, 400);
    }
    const rawTopic = typeof body.topic === "string" ? body.topic.trim() : "";
    const topic: ContactTopic = (CONTACT_TOPICS as readonly string[]).includes(rawTopic)
      ? (rawTopic as ContactTopic)
      : "general";
    const store = createD1Store(c.env.DB);
    const saved = await store.contact.add({ name, email, topic, message });
    return c.json({ id: saved.id, ok: true }, 201);
  });

  // ---- API: Admin moderation & contact inbox ---------------------------------

  function isAdminPasscodeRequired(c: Context<{ Bindings: WorkerEnv }>): boolean {
    return c.env.REQUIRE_ADMIN_PASSCODE?.trim().toLowerCase() === "true";
  }

  const handleAdminStatus = (c: Context<{ Bindings: WorkerEnv }>) => {
    c.header("Cache-Control", "no-store");
    const passcodeRequired = isAdminPasscodeRequired(c);
    const expected = c.env.ADMIN_PASSCODE ?? "";
    const authenticated = !passcodeRequired || Boolean(expected && passcodeMatches(readAdminPasscode(c), expected));
    return c.json({ ok: authenticated, authenticated, passcodeRequired });
  };

  app.get("/api/admin/status", handleAdminStatus);
  app.get("/api/admin/auth", handleAdminStatus);

  app.use("/api/admin/*", async (c, next) => {
    c.header("Cache-Control", "no-store");
    if (c.req.path === "/api/admin/status" || c.req.path === "/api/admin/auth") return next();
    if (!isAdminPasscodeRequired(c)) return next();
    const expected = c.env.ADMIN_PASSCODE ?? "";
    if (!expected || !passcodeMatches(readAdminPasscode(c), expected)) {
      const check = adminLimiter.check(`${clientIp(c)}|${c.req.header("x-client-id") ?? ""}`);
      if (!check.ok) {
        c.header("Retry-After", String(check.retryAfter));
        return c.json({ error: "Too many updates — take a breather and try again in a minute." }, 429);
      }
      return c.json({ error: "Admin passcode required" }, 401);
    }
    return next();
  });

  const handleListSubmissions = async (c: Context<{ Bindings: WorkerEnv }>) => {
    const raw = c.req.query("status") ?? "pending";
    if (!SUBMISSION_FILTERS.includes(raw as SubmissionFilter)) {
      return c.json({ error: "status must be one of pending, approved, rejected, all" }, 400);
    }
    const store = createD1Store(c.env.DB);
    return c.json(await store.listSubmissions(raw as SubmissionFilter));
  };

  app.get("/api/admin/submissions", handleListSubmissions);
  app.get("/api/admin/venues", handleListSubmissions);

  app.post("/api/admin/submissions/:id/approve", async (c) => {
    const store = createD1Store(c.env.DB);
    return c.json({ submission: await store.approveSubmission(c.req.param("id")) });
  });

  app.post("/api/admin/submissions/:id/reject", async (c) => {
    const body = await parseJsonBody(c);
    if (!body.ok) return c.json({ error: "Malformed request" }, 400);
    const parsed = rejectSchema.safeParse(body.data ?? {});
    if (!parsed.success) return c.json({ error: "Check the note", fields: formatIssues(parsed.error) }, 400);
    const note = parsed.data.note ? parsed.data.note : null;
    const store = createD1Store(c.env.DB);
    return c.json({ submission: await store.rejectSubmission(c.req.param("id"), note) });
  });

  app.get("/api/admin/reports", async (c) => {
    const store = createD1Store(c.env.DB);
    return c.json({ reports: await store.listRecentReports() });
  });

  app.get("/api/admin/contact", async (c) => {
    const raw = c.req.query("status") ?? "all";
    if (raw !== "all" && !(CONTACT_STATUSES as readonly string[]).includes(raw)) {
      return c.json({ error: "status must be one of unread, read, resolved, all" }, 400);
    }
    const store = createD1Store(c.env.DB);
    const [messages, counts] = await Promise.all([
      store.contact.list(raw as ContactStatus | "all"),
      store.contact.counts(),
    ]);
    return c.json({ messages, counts });
  });

  app.patch("/api/admin/contact/:id", async (c) => {
    const body = await parseJsonBody(c);
    if (!body.ok) return c.json({ error: "Malformed request" }, 400);
    const parsed = contactStatusSchema.safeParse(body.data ?? {});
    if (!parsed.success) {
      return c.json(
        { error: "status must be one of unread, read, resolved", fields: formatIssues(parsed.error) },
        400,
      );
    }
    const store = createD1Store(c.env.DB);
    const message = await store.contact.setStatus(c.req.param("id"), parsed.data.status);
    if (!message) return c.json({ error: "Message not found" }, 404);
    return c.json({ message, counts: await store.contact.counts() });
  });

  app.delete("/api/admin/contact/:id", async (c) => {
    const store = createD1Store(c.env.DB);
    if (!(await store.contact.delete(c.req.param("id")))) {
      return c.json({ error: "Message not found" }, 404);
    }
    return c.json({ ok: true, counts: await store.contact.counts() });
  });

  app.get("/api/admin/scrape/last", (c) => {
    return c.json({ run: null, running: false });
  });

  app.post("/api/admin/scrape", (c) => {
    return c.json(
      { error: "The hybrid browser scraper runs offline via CLI and is not available inside the edge Worker." },
      501,
    );
  });

  app.all("/api/*", (c) => c.json({ error: "Not found" }, 404));

  // Fallback to Cloudflare Workers static ASSETS binding.
  // Known SPA routes get the app shell; everything else unknown is a real 404.
  app.all("*", async (c) => {
    if (!c.env.ASSETS) return c.text("Not found", 404);
    const url = new URL(c.req.url);
    const pathname = url.pathname;
    const isRead = c.req.method === "GET" || c.req.method === "HEAD";
    const seoRoute =
      pathname === "/" || pathname === "/stats" || pathname === "/bands" ? (pathname as "/" | "/stats" | "/bands") : null;
    const spaRoute = seoRoute !== null || SPA_ROUTES.has(pathname);

    let assetResponse: Response;
    if (spaRoute && pathname !== "/") {
      // Serve the SPA shell regardless of the assets not_found_handling setting.
      const shellUrl = new URL("/", url.origin);
      assetResponse = await c.env.ASSETS.fetch(new Request(shellUrl.toString(), { method: "GET", headers: c.req.raw.headers }));
    } else {
      assetResponse = await c.env.ASSETS.fetch(c.req.raw);
    }
    const typed = withAssetContentType(assetResponse, spaRoute ? "/" : pathname);

    if (spaRoute && typed.ok) {
      const headers = new Headers(typed.headers);
      headers.delete("Content-Length");
      headers.set("Content-Type", "text/html; charset=utf-8");
      if (isRead && seoRoute && (typed.headers.get("Content-Type") ?? "text/html").toLowerCase().includes("text/html")) {
        const html = await typed.text();
        let counts: SpaSeoCounts | null = null;
        try {
          counts = spaSeoCountsFromDirectory(await createD1Store(c.env.DB).listStatesDirectoryCounts());
        } catch {
          counts = null; // fall back to countless titles/descriptions
        }
        const enriched = injectSpaSeoHtml(html, seoRoute, counts);
        return new Response(c.req.method === "HEAD" ? null : enriched, { status: 200, headers });
      }
      return new Response(c.req.method === "HEAD" ? null : typed.body, { status: 200, headers });
    }

    if (typed.status === 404 && isRead && !looksLikeStaticAsset(pathname)) {
      return c.html(renderNotFoundHtml("Page Not Found", "We couldn't find that page on SwingDanceSpot."), 404);
    }
    return typed;
  });

  app.onError((error, c) => {
    if (error instanceof NotFoundError) return c.json({ error: error.message }, 404);
    if (error instanceof LocationError) {
      return c.json({ error: error.message, fields: { lat: error.message } }, 400);
    }
    console.error(error);
    return c.json({ error: "Something went wrong on our side." }, 500);
  });

  return app;
}

const workerApp = createWorkerApp();

export default {
  fetch: (request: Request, env: WorkerEnv, ctx: ExecutionContext) => workerApp.fetch(request, env, ctx),
};
