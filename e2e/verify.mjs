/**
 * End-to-end verification for SwingDanceSpot.
 *
 * Boots the production build (`npm run build` first) on a throwaway database,
 * freezes the browser clock at Sunday Dec 20 2026, 11:45 AM Central, and walks
 * through every core flow while recording a video.
 *
 *   npm run build && npm run e2e
 *
 * Env: E2E_PORT (default 3100), E2E_OUT (default .e2e), E2E_HEADED=1.
 */
import { spawn } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium, request } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PORT = Number(process.env.E2E_PORT ?? 3100);
const BASE = `http://127.0.0.1:${PORT}`;
const OUT = path.resolve(root, process.env.E2E_OUT ?? ".e2e");
const SUNDAY_NOON = new Date("2026-12-20T17:45:00Z"); // Sun Dec 20 2026, 11:45 AM CST
const FRIDAY_NOON = new Date("2026-12-18T18:00:00Z"); // Fri Dec 18 2026, 12:00 PM CST
const DESKTOP = { width: 1280, height: 800 };
const MOBILE = { width: 390, height: 844 };
const HSDS = "hsds-sunday-swing-everton-hall";
const ADMIN_PASS = "e2e-admin-passcode";

/* ------------------------------------------------------------------ helpers */

const results = [];
let current = "";

function check(condition, message) {
  if (!condition) throw new Error(`${current}: ${message}`);
}

function equalSets(actual, expected, message) {
  const a = [...actual].sort();
  const e = [...expected].sort();
  check(JSON.stringify(a) === JSON.stringify(e), `${message}\n  expected ${JSON.stringify(e)}\n  actual   ${JSON.stringify(a)}`);
}

async function step(name, fn) {
  current = name;
  const started = Date.now();
  try {
    await fn();
    results.push({ name, ok: true, ms: Date.now() - started });
    console.log(`  ✓ ${name}`);
  } catch (error) {
    results.push({ name, ok: false, ms: Date.now() - started, error });
    console.log(`  ✗ ${name}\n    ${String(error?.message ?? error).split("\n").join("\n    ")}`);
    throw error;
  }
}

async function waitFor(fn, message, timeout = 10000) {
  const until = Date.now() + timeout;
  let last;
  while (Date.now() < until) {
    last = await fn();
    if (last) return last;
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`${current}: timed out waiting for ${message}`);
}

/** Independent re-implementation of the schedule rules, used to cross-check the UI. */
const civil = (date) => new Date(`${date}T00:00:00Z`);
const iso = (d) => d.toISOString().slice(0, 10);
function occurs(schedule, date) {
  const d = civil(date);
  if (!schedule.daysOfWeek.includes(d.getUTCDay())) return null;
  if (schedule.frequency === "weekly") return "confirmed";
  if (schedule.frequency === "monthly" && schedule.weekOfMonth?.length) {
    return schedule.weekOfMonth.includes(Math.floor((d.getUTCDate() - 1) / 7) + 1) ? "confirmed" : null;
  }
  return "possible";
}
function expectedWindow(venues, from, to) {
  const confirmed = [];
  const possible = [];
  for (const venue of venues) {
    let status = null;
    for (let d = civil(from); iso(d) <= to; d = new Date(d.getTime() + 86400000)) {
      const hit = occurs(venue.schedule, iso(d));
      if (hit === "confirmed") status = "confirmed";
      else if (hit === "possible" && !status) status = "possible";
    }
    if (status === "confirmed") confirmed.push(venue.id);
    if (status === "possible") possible.push(venue.id);
  }
  return { confirmed, possible };
}

/* ----------------------------------------------------- recording overlays */

const OVERLAY = () => {
  if (window.__e2eOverlay) return;
  window.__e2eOverlay = true;
  const install = () => {
    const cursor = document.createElement("div");
    cursor.setAttribute("aria-hidden", "true");
    cursor.style.cssText =
      "position:fixed;left:0;top:0;width:24px;height:24px;z-index:2147483647;pointer-events:none;transform:translate(-100px,-100px);will-change:transform";
    cursor.innerHTML =
      '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M3 2l17 10-7.5 1.7L9 21z" fill="#1e1a16" stroke="#fff" stroke-width="1.7" stroke-linejoin="round"/></svg>';
    document.documentElement.appendChild(cursor);
    window.addEventListener(
      "mousemove",
      (e) => {
        cursor.style.transform = `translate(${e.clientX - 3}px, ${e.clientY - 2}px)`;
      },
      true,
    );
    window.addEventListener(
      "mousedown",
      (e) => {
        const ring = document.createElement("div");
        ring.style.cssText = `position:fixed;left:${e.clientX - 16}px;top:${e.clientY - 16}px;width:32px;height:32px;border-radius:50%;border:3px solid rgba(224,161,39,.95);z-index:2147483646;pointer-events:none;transition:transform .45s ease-out,opacity .45s ease-out`;
        document.documentElement.appendChild(ring);
        requestAnimationFrame(() => {
          ring.style.transform = "scale(1.8)";
          ring.style.opacity = "0";
        });
        setTimeout(() => ring.remove(), 600);
      },
      true,
    );
    const keyLabel = document.createElement("div");
    keyLabel.setAttribute("aria-hidden", "true");
    keyLabel.style.cssText =
      "position:fixed;left:50%;bottom:28px;transform:translateX(-50%);padding:8px 16px;border-radius:12px;background:rgba(30,26,22,.9);color:#fff;font:600 18px/1.2 system-ui,sans-serif;z-index:2147483647;pointer-events:none;opacity:0;transition:opacity .2s";
    document.documentElement.appendChild(keyLabel);
    let hideTimer;
    const names = { Escape: "Esc", Enter: "↵ Enter", Tab: "⇥ Tab", ArrowDown: "↓", ArrowUp: "↑", ArrowLeft: "←", ArrowRight: "→", Backspace: "⌫", " ": "Space" };
    window.addEventListener(
      "keydown",
      (e) => {
        if (e.target instanceof HTMLInputElement && e.target.type === "password") return;
        if (["Shift", "Control", "Alt", "Meta"].includes(e.key)) return;
        const combo = e.metaKey || e.ctrlKey || e.altKey;
        if (!combo && e.key.length === 1) return;
        const parts = [e.metaKey && "⌘", e.ctrlKey && "Ctrl", e.altKey && "⌥", names[e.key] ?? e.key].filter(Boolean);
        keyLabel.textContent = parts.join(" ");
        keyLabel.style.opacity = "1";
        clearTimeout(hideTimer);
        hideTimer = setTimeout(() => (keyLabel.style.opacity = "0"), 1000);
      },
      true,
    );
  };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", install);
  else install();
};

/* -------------------------------------------------------------- page actions */

function actions(page) {
  const pause = (ms = 350) => page.waitForTimeout(ms);
  const point = async (locator) => {
    await locator.scrollIntoViewIfNeeded();
    const box = await locator.boundingBox();
    if (!box) throw new Error(`${current}: element not visible`);
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await page.mouse.move(x, y, { steps: 12 });
    await pause(160);
    return { x, y };
  };
  const click = async (locator, wait = 350) => {
    await point(locator);
    await locator.click();
    await pause(wait);
  };
  const type = async (locator, text) => {
    await click(locator, 100);
    await locator.pressSequentially(text, { delay: 18 });
    await pause(150);
  };
  const ids = () => page.$$eval('[data-testid="venue-list"] [data-testid="venue-card"]', (els) => els.map((e) => e.dataset.venueId));
  const count = async () => Number(await page.getByTestId("result-count").innerText());
  const possibleCount = async () => {
    const el = page.getByTestId("possible-count");
    if (!(await el.isVisible().catch(() => false))) return 0;
    return Number((await el.innerText()).match(/\d+/)[0]);
  };
  const metroBubbles = () =>
    page.$$eval(".sm-cluster", (els) =>
      Object.fromEntries(
        els
          .filter((e) => e.querySelector(".sm-cluster__label"))
          .map((e) => [e.querySelector(".sm-cluster__label").textContent, Number(e.querySelector(".sm-cluster__bubble").textContent)]),
      ),
    );
  const card = (id) => page.locator(`[data-testid="venue-list"] [data-venue-id="${id}"]`);
  return { pause, point, click, type, ids, count, possibleCount, metroBubbles, card };
}

/** Arm move tracking right after load so later flights are always observed. */
async function armMap(page) {
  await page.waitForFunction(() => Boolean(window.__swingmap));
  await page.evaluate(() => {
    const map = window.__swingmap;
    if (map.__e2e) return;
    map.__e2e = { moving: false, last: "" };
    map.on("movestart zoomstart", () => (map.__e2e.moving = true));
    map.on("moveend", () => (map.__e2e.moving = false));
  });
}

/** Waits until the Leaflet view has settled and, best effort, the vector basemap has drawn. */
async function mapIdle(page) {
  await page.waitForFunction(
    () => {
      const map = window.__swingmap;
      if (!map?.__e2e || map.__e2e.moving || map._animatingZoom) return false;
      const view = `${map.getCenter().lat.toFixed(6)},${map.getCenter().lng.toFixed(6)},${map.getZoom()}`;
      const stable = view === map.__e2e.last;
      map.__e2e.last = view;
      return stable;
    },
    null,
    { timeout: 20000, polling: 250 },
  );
  await page
    .waitForFunction(
      () => {
        let ready = true;
        window.__swingmap.eachLayer((layer) => {
          if (layer._glMap && !layer._glMap.areTilesLoaded()) ready = false;
        });
        return ready;
      },
      null,
      { timeout: 8000, polling: 250 },
    )
    .catch(() => {});
}

/* ------------------------------------------------------------------ server */

async function startServer(dataDir) {
  const child = spawn(process.execPath, ["--disable-warning=ExperimentalWarning", "dist/server/index.js"], {
    cwd: root,
    env: {
      ...process.env,
      NODE_ENV: "production",
      PORT: String(PORT),
      HOST: "127.0.0.1",
      DATA_DIR: dataDir,
      SWINGMAP_ADMIN_PASSCODE: ADMIN_PASS,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (d) => (log += d));
  child.stderr.on("data", (d) => (log += d));
  const until = Date.now() + 15000;
  while (Date.now() < until) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return { child, log: () => log };
    } catch {}
    if (child.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 200));
  }
  child.kill();
  throw new Error(`server failed to start:\n${log}`);
}

/* -------------------------------------------------------------------- main */

const browserArgs = ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];

async function main() {
  await mkdir(OUT, { recursive: true });
  const dataDir = await mkdtemp(path.join(tmpdir(), "swingmap-e2e-db-"));
  const videoDir = await mkdtemp(path.join(tmpdir(), "swingmap-e2e-video-"));
  const server = await startServer(dataDir);
  const api = await request.newContext({ baseURL: BASE });
  const browser = await chromium.launch({ headless: !process.env.E2E_HEADED, args: browserArgs, ...(process.env.E2E_CHROME ? { executablePath: process.env.E2E_CHROME } : {}) });
  const problems = [];
  let videoPath = null;
  let passed = false;

  const watch = (page, label) => {
    page.on("pageerror", (e) => problems.push(`${label} pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() !== "error") return;
      const url = m.location()?.url ?? "";
      // Third-party resources (map glyph ranges, YouTube) are not ours to fix.
      if (url && !url.startsWith(BASE)) return;
      if (/glyph range|Failed to load resource/.test(m.text())) return;
      problems.push(`${label} console: ${m.text()}`);
    });
  };

  try {
    console.log(`SwingDanceSpot e2e against ${BASE} (db: ${dataDir})`);
    let seed;

    await step("API: health, seed data and validation", async () => {
      seed = (await (await api.get("/api/venues")).json()).venues;
      const health = await (await api.get("/api/health")).json();
      check(health.ok && health.venues === seed.length, `health reported ${JSON.stringify(health)}`);
      check(seed.length === 41, `expected 41 venues, got ${seed.length}`);
      check(seed.every((v) => v.origin === "seed"), "all venues should be seed venues");
      const videos = seed.reduce((n, v) => n + v.youtubeVideos.length, 0);
      check(videos === 25, `expected 25 YouTube links, got ${videos}`);
      const one = await api.get(`/api/venues/${HSDS}`);
      check(one.ok(), "GET /api/venues/:id failed");
      check((await api.get("/api/venues/nope")).status() === 404, "unknown venue should 404");
      const bad = await api.post("/api/venues", { data: { name: "" }, headers: { "x-client-id": "e2e-validation-client" } });
      check(bad.status() === 400, `invalid submission should 400, got ${bad.status()}`);
      const badVote = await api.post(`/api/venues/${HSDS}/tags`, {
        data: { kind: "crowd", value: "a million" },
        headers: { "x-client-id": "e2e-validation-client" },
      });
      check(badVote.status() === 400, "invalid tag vote should 400");
    });

    /* -------------------------------------------- recorded desktop walkthrough */
    const context = await browser.newContext({
      viewport: DESKTOP,
      ...(process.env.E2E_NO_VIDEO ? {} : { recordVideo: { dir: videoDir, size: DESKTOP } }),
      geolocation: { latitude: 31.5493, longitude: -97.1467 },
    });
    await context.clock.install({ time: SUNDAY_NOON });
    await context.addInitScript(OVERLAY);
    const page = await context.newPage();
    watch(page, "desktop");
    const ui = actions(page);

    await step("Loads the app with all 41 dances, a vector basemap and metro clusters", async () => {
      await page.goto(BASE);
      await page.getByTestId("venue-card").first().waitFor();
      await armMap(page);
      check((await ui.count()) === seed.length, "heading should count 29 swing nights");
      check((await ui.ids()).length === seed.length, "list should render 29 cards");
      await page.waitForSelector(".leaflet-container[data-basemap]");
      const basemap = await page.$eval(".leaflet-container", (el) => el.dataset.basemap);
      check(basemap === "vector" || basemap === "raster", `unexpected basemap ${basemap}`);
      await mapIdle(page);
      const bubbles = await ui.metroBubbles();
      const expectedBubbles = { Austin: 13, DFW: 11, Houston: 5, "San Antonio": 8, "College Station": 1, Lubbock: 1, "El Paso": 1, Fredericksburg: 1 };
      check(
        Object.keys(bubbles).length === Object.keys(expectedBubbles).length && Object.entries(expectedBubbles).every(([k, n]) => bubbles[k] === n),
        `metro bubbles ${JSON.stringify(bubbles)}`,
      );
      await page.screenshot({ path: path.join(OUT, "01-desktop-all-texas.png") });
      await ui.pause(600);
    });

    await step("Tonight highlights 10 confirmed + 4 check-calendar dances and dims the rest", async () => {
      await ui.click(page.getByRole("button", { name: "Tonight", exact: true }), 700);
      const expected = expectedWindow(seed, "2026-12-20", "2026-12-20");
      check((await ui.count()) === 10, `expected 10 confirmed tonight, got ${await ui.count()}`);
      check((await ui.possibleCount()) === 4, "expected 4 select-date dances tonight");
      equalSets(await ui.ids(), [...expected.confirmed, ...expected.possible], "tonight's list");
      equalSets(expected.confirmed, [
        "billy-bobs-texas-fort-worth",
        "continental-club-wednesday-western-swing",
        "floores-country-store-helotes",
        "gruene-hall-new-braunfels",
        HSDS,
        "luckenbach-dance-hall",
        "mercer-dancehall-driftwood",
        "sagebrush-austin",
        "the-white-horse-austin",
        "whiskey-river-north-houston",
      ], "independent schedule check for tonight");
      const chip = await ui.card("continental-club-wednesday-western-swing").getByTestId("date-chip").innerText();
      check(chip.includes("Tonight · 6:30 PM"), `continental chip was "${chip}"`);
      const bubbles = await ui.metroBubbles();
      check(bubbles.Austin === 4 && bubbles.Houston === 3 && bubbles["San Antonio"] === 3, `tonight bubbles ${JSON.stringify(bubbles)}`);
      check((await page.locator(".sm-cluster--empty").count()) === 2, "two metros (College Station, Lubbock) should be dimmed tonight");
      await page.screenshot({ path: path.join(OUT, "02-tonight.png") });
      if (!(await page.getByTestId("inactive-hide").isVisible())) await ui.click(page.getByRole("button", { name: "Map key" }), 200);
      await ui.click(page.getByTestId("inactive-hide"), 700);
      check(Object.keys(await ui.metroBubbles()).length === 6, "hide mode should drop metros with nothing tonight");
      await ui.click(page.getByTestId("inactive-dim"), 400);
    });

    await step("This weekend on a Sunday covers just tonight (Fri–Sun window)", async () => {
      await ui.click(page.getByRole("button", { name: "This weekend" }), 700);
      const heading = await page.getByTestId("result-heading").innerText();
      check(/this weekend/i.test(heading), `heading was "${heading}"`);
      check((await ui.count()) === 10 && (await ui.possibleCount()) === 4, "weekend on Sunday should equal tonight");
    });

    await step("Single date: Sat Jan 9, 2027 shows 13 confirmed + 3 possible", async () => {
      await ui.click(page.getByTestId("date-picker-button"), 400);
      const popover = page.getByTestId("date-popover");
      await ui.click(popover.getByRole("button", { name: "Go to the Next Month" }), 300);
      await ui.click(popover.getByRole("button", { name: /January 9th, 2027/ }), 800);
      const expected = expectedWindow(seed, "2027-01-09", "2027-01-09");
      check((await ui.count()) === 13, `expected 13, got ${await ui.count()}`);
      check((await ui.possibleCount()) === 3, "expected 3 possible");
      equalSets(await ui.ids(), [...expected.confirmed, ...expected.possible], "Jan 9 list");
      const chip = await ui.card("donns-depot-live-swing").getByTestId("date-chip").innerText();
      check(chip.includes("Sat Jan 9 · 9:00 PM"), `donn's chip was "${chip}"`);
      await page.screenshot({ path: path.join(OUT, "03-date-jan-9.png") });
    });

    await step("Date range: Dec 24–27 shows 25 confirmed + 5 possible", async () => {
      await ui.click(page.getByTestId("range-picker-button"), 400);
      const popover = page.getByTestId("range-popover");
      await ui.click(popover.getByRole("button", { name: /December 24th, 2026/ }), 250);
      await ui.click(popover.getByRole("button", { name: /December 27th, 2026/ }), 250);
      await ui.click(page.getByTestId("apply-range"), 800);
      const expected = expectedWindow(seed, "2026-12-24", "2026-12-27");
      check((await ui.count()) === 25, `expected 25, got ${await ui.count()}`);
      check((await ui.possibleCount()) === 5, `expected 5 possible, got ${await ui.possibleCount()}`);
      equalSets(await ui.ids(), [...expected.confirmed, ...expected.possible], "range list");
      const xmasEve = await page.getByText("Christmas Eve — confirm with the organizer").count();
      check(xmasEve > 0, "holiday hint should show for Dec 24 dances");
      await page.screenshot({ path: path.join(OUT, "04-range-dec-24-27.png") });
      await ui.click(page.getByRole("button", { name: "Any day" }), 600);
      check((await ui.count()) === seed.length, "Any day should restore 29");
    });

    await step("Filters and keyword search narrow the list instantly", async () => {
      await ui.click(page.getByTestId("filter-music"), 300);
      await ui.click(page.getByTestId("filter-music-options").getByRole("checkbox", { name: /Live Band/ }), 500);
      const live = seed.filter((v) => v.musicType !== "dj").length;
      check((await ui.count()) === live, `live band filter expected ${live}, got ${await ui.count()}`);
      await ui.click(page.getByTestId("filter-music-options").getByRole("button", { name: "Done" }), 300);
      check((await page.getByTestId("filter-college").count()) === 0, "College clubs chip should be removed");
      await ui.click(page.getByTestId("region-college"), 800);
      check((await ui.count()) <= 4, "College Scenes + live band should be a small subset");
      await ui.click(page.getByTestId("region-all"), 600);
      await ui.click(page.getByRole("button", { name: /^Clear 1$/ }), 500);
      check((await ui.count()) === seed.length, "clearing filters restores 29");
      await ui.click(page.getByTestId("region-college"), 1200);
      await mapIdle(page);
      equalSets((await ui.ids()), ["aggiewesties-college-station", "texas-tech-country-swing-lubbock", "utd-stop-pretending-you-cant-dance", "utsa-swing-dance-society-thursday"], "College Scenes list");
      const bubbleCounts = await page.locator(".sm-cluster__bubble").allInnerTexts();
      const mapMarkers = (await page.locator(".sm-pin").count()) + bubbleCounts.reduce((n, s) => n + (Number(s.trim()) || 0), 0);
      check(mapMarkers === 4, `College Scenes map should show only 4 venues, markers total ${mapMarkers}`);
      await page.screenshot({ path: path.join(OUT, "06b-college-scenes.png") });
      await ui.click(page.getByTestId("region-college"), 1000);
      check((await ui.count()) === seed.length, "clicking College Scenes again toggles back to all 29");
      await mapIdle(page);
      await ui.type(page.getByTestId("search"), "Everton");
      await ui.pause(400);
      const found = await ui.ids();
      check(found.includes(HSDS) && found.length < seed.length, `search results ${JSON.stringify(found)}`);
    });

    await step("Venue detail: schedule, upcoming dates and unconfirmed fields", async () => {
      await ui.click(ui.card(HSDS).getByRole("button", { name: /Houston Swing Dance Society — Sunday Social/ }), 1200);
      const detail = page.getByTestId("venue-detail");
      await detail.waitFor();
      check((await page.getByTestId("detail-name").innerText()).startsWith("Houston Swing Dance Society"), "detail name");
      const dates = await page.getByTestId("upcoming-dates").locator("li").allInnerTexts();
      check(dates.length === 4 && dates[0].includes("Tonight · 7:30 PM"), `upcoming dates ${JSON.stringify(dates)}`);
      check(dates[1].includes("Sun Dec 27 · 7:30 PM"), `second date ${dates[1]}`);
      check(await page.getByTestId("unconfirmed-crowd").isVisible(), "null crowd size should read as unconfirmed");
      check(await page.getByTestId("unconfirmed-floor").isVisible(), "null floor type should read as unconfirmed");
      const vibe = await page.getByTestId("detail-vibe").innerText();
      check(vibe.includes("Enter on Everton Street"), "seed parking notes shown verbatim");
      await mapIdle(page);
      check((await page.locator(".sm-pin--selected").count()) === 1, "selected venue pin should be highlighted on the map");
      await page.screenshot({ path: path.join(OUT, "05-detail.png") });
    });

    await step("YouTube clips load the embed only when clicked", async () => {
      const clips = page.getByTestId("youtube-clip");
      check((await clips.count()) === 2, "HSDS has 2 clips");
      check((await page.getByTestId("youtube-iframe").count()) === 0, "no iframe before click");
      await ui.click(clips.first().getByTestId("youtube-play"), 2500);
      const src = await page.getByTestId("youtube-iframe").getAttribute("src");
      const venue = seed.find((v) => v.id === HSDS);
      check(src.includes(`youtube-nocookie.com/embed/${venue.youtubeVideos[0].videoId}`), `iframe src ${src}`);
      await page.screenshot({ path: path.join(OUT, "06-youtube-embed.png") });
    });

    const reportText = "Moving to Fridays starting January 8 (E2E)";
    await step("Community: confirm still active, crowd + floor votes, schedule-change report", async () => {
      const detail = page.getByTestId("venue-detail");
      await ui.click(detail.getByTestId("confirm-active"), 700);
      check((await detail.getByTestId("confirm-count").innerText()) === "1", "confirm count should be 1");
      check((await detail.getByTestId("confirm-active").getAttribute("aria-pressed")) === "true", "confirm button pressed");
      await ui.click(page.getByTestId("unconfirmed-crowd"), 300);
      await ui.click(page.getByTestId("vote-crowd").getByRole("button", { name: /100–200/ }), 600);
      check((await page.getByTestId("field-crowd").innerText()).includes("Community: 100–200 dancers (1)"), "crowd vote shown");
      await ui.click(page.getByTestId("unconfirmed-floor"), 300);
      await ui.click(page.getByTestId("vote-floor").getByRole("button", { name: /Sprung Wood/ }), 600);
      check((await page.getByTestId("field-floor").innerText()).includes("Community: Sprung Wood (1)"), "floor vote shown");

      await ui.click(page.getByTestId("open-report"), 500);
      const modal = page.getByTestId("report-modal");
      await modal.waitFor();
      await ui.click(modal.getByText("Moved to a different night"), 200);
      await ui.type(page.getByTestId("report-details"), reportText);
      await modal.locator('input[type="date"]').fill("2027-01-08");
      await ui.click(page.getByTestId("submit-report"), 900);
      check(!(await modal.isVisible().catch(() => false)), "report modal should close");
      check((await page.getByTestId("detail-reports").innerText()).includes(reportText), "report shown on the detail");
      await page.screenshot({ path: path.join(OUT, "07-community.png") });
      await page.keyboard.press("Escape");
      await ui.pause(500);
      const banner = await ui.card(HSDS).getByTestId("report-banner").innerText();
      check(banner.includes("Fridays"), `card banner "${banner}"`);
      check((await ui.card(HSDS).getByTestId("tag-chip-crowd").innerText()).includes("100–200"), "crowd chip on card");
      check((await ui.card(HSDS).getByTestId("tag-chip-floor").innerText()).includes("Sprung Wood"), "floor chip on card");
    });

    await step("Community data persists across reloads and in the database", async () => {
      await page.reload();
      await page.getByTestId("venue-card").first().waitFor();
      await armMap(page);
      await ui.type(page.getByTestId("search"), "Everton");
      await ui.pause(400);
      const cardEl = ui.card(HSDS);
      check((await cardEl.getByTestId("confirm-count").innerText()) === "1", "confirm count after reload");
      check((await cardEl.getByTestId("confirm-active").getAttribute("aria-pressed")) === "true", "still confirmed by me");
      check((await cardEl.getByTestId("tag-chip-crowd").innerText()).includes("100–200"), "crowd tag after reload");
      check((await cardEl.getByTestId("report-banner").innerText()).includes("Fridays"), "report after reload");
      const fresh = await (await api.get(`/api/venues/${HSDS}`)).json();
      const v = fresh.venue ?? fresh;
      check(v.community.confirmCount === 1 && v.community.lastConfirmedAt, "API confirm count");
      check(v.community.crowdVotes["100–200"] === 1 && v.community.floorVotes["Sprung Wood"] === 1, "API tag votes");
      check(v.community.reports.some((r) => r.details === reportText && r.kind === "night_change"), "API report");
      await ui.click(cardEl.getByTestId("tag-chip-crowd"), 400);
      await page.screenshot({ path: path.join(OUT, "08-after-reload.png") });
      await page.keyboard.press("Escape");
      await page.getByTestId("search").fill("");
      await ui.pause(400);
    });

    await step('"Search this area" appears only after the user moves the map, then filters and clears', async () => {
      await ui.click(page.getByTestId("region-austin"), 400);
      await mapIdle(page);
      await ui.pause(500);
      check(!(await page.getByTestId("search-area").isVisible().catch(() => false)), "programmatic fly must not show Search this area");
      check((await ui.count()) === 13, "Austin pill shows 13");
      const { x: cx, y: cy } = await page.evaluate(() => {
        const rect = document.querySelector('[data-testid="map"]').getBoundingClientRect();
        for (const [fx, fy] of [[0.55, 0.3], [0.7, 0.25], [0.4, 0.2], [0.8, 0.45], [0.5, 0.5]]) {
          const x = rect.left + rect.width * fx;
          const y = rect.top + rect.height * fy;
          const el = document.elementFromPoint(x, y);
          if (el && !el.closest(".leaflet-marker-icon, .leaflet-control, button, [role='group']")) return { x, y };
        }
        return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
      });
      await page.mouse.move(cx, cy, { steps: 10 });
      await page.mouse.down();
      await page.mouse.move(cx + 260, cy - 60, { steps: 18 });
      await page.mouse.up();
      await mapIdle(page);
      await page.getByTestId("search-area").waitFor({ timeout: 5000 });
      await ui.click(page.getByTestId("search-area"), 700);
      const expected = await page.evaluate(async () => {
        const b = window.__swingmap.getBounds();
        const { venues } = await (await fetch("/api/venues")).json();
        return venues.filter((v) => b.contains([v.lat, v.lng])).map((v) => v.id);
      });
      check(await page.getByTestId("clear-area").isVisible(), "Map area chip visible");
      equalSets(await ui.ids(), expected, "venues inside the searched area");
      await page.screenshot({ path: path.join(OUT, "09-search-this-area.png") });
      await ui.click(page.getByTestId("clear-area-map"), 600);
      check((await ui.count()) === seed.length, "clearing the area restores all 29");
      await ui.click(page.getByTestId("region-all"), 800);
      await mapIdle(page);
    });

    const newName = "Waco Wednesday Swing (E2E)";
    let newId;
    await step("Submit a Dance validates, persists, and is held for review (not shown publicly)", async () => {
      await ui.click(page.getByTestId("open-submit"), 500);
      const modal = page.getByTestId("submit-modal");
      await modal.waitFor();
      await ui.click(page.getByTestId("submit-dance"), 400);
      check(/fields? needs? attention/.test(await modal.innerText()), "empty form should show validation errors");
      await ui.type(modal.locator('input[name="name"]'), newName);
      await ui.type(modal.locator('input[name="organizer"]'), "Heart of Texas Swing");
      await ui.type(modal.locator('input[name="city"]'), "Waco");
      await ui.type(modal.locator('input[name="address"]'), "700 Austin Ave, Waco, TX 76701");
      await ui.click(modal.getByRole("button", { name: /^Medium/ }), 150);
      await ui.click(page.getByTestId("submit-days").getByRole("button", { name: "Wed" }), 150);
      await modal.locator('input[name="lessonStart"]').fill("19:30");
      await modal.locator('input[name="socialStart"]').fill("20:15");
      await modal.locator('input[name="socialEnd"]').fill("23:00");
      await ui.point(page.getByTestId("schedule-preview"));
      const preview = await page.getByTestId("schedule-preview").innerText();
      check(/Every Wednesday/.test(preview) && /Social 8:15 PM/.test(preview), `schedule preview "${preview}"`);
      await ui.click(page.getByTestId("submit-styles").getByRole("button", { name: "Lindy Hop" }), 120);
      await ui.click(page.getByTestId("submit-styles").getByRole("button", { name: "East Coast Swing" }), 120);
      await ui.click(page.getByTestId("submit-music").getByRole("button", { name: /Live Band/ }), 120);
      await ui.point(modal.getByLabel("Beginner lesson"));
      await modal.getByLabel("Beginner lesson").check();
      await ui.type(modal.locator('input[name="lessonNotes"]'), "Drop-in, no partner needed");
      await ui.type(modal.locator('input[name="coverCharge"]'), "$10 / $5 students");
      await ui.type(modal.locator('input[name="website"]'), "heartoftexasswing.example.org");
      const clipUrl = seed.find((v) => v.id === HSDS).youtubeVideos[1].url;
      await ui.type(modal.locator('input[name="youtubeUrl"]'), clipUrl);
      await modal.getByAltText("Video preview").waitFor();
      await ui.click(page.getByTestId("submit-dance"), 1500);
      check(!(await modal.isVisible().catch(() => false)), "submit modal should close");
      const toastText = await page.getByTestId("toast").first().innerText();
      check(toastText.includes("Submitted for review! Once approved, it will appear on SwingDanceSpot."), `review toast: "${toastText}"`);
      check(!(await page.getByTestId("venue-detail").isVisible().catch(() => false)), "pending submission must not open in detail");
      await mapIdle(page);
      check((await page.locator(".sm-pin--community").count()) === 0, "pending submission must not show a map pin");
      await page.screenshot({ path: path.join(OUT, "10-submitted-dance.png") });

      const before = (await (await api.get("/api/venues")).json()).venues;
      check(before.length === seed.length, `pending submission must stay hidden; public API listed ${before.length}`);
      check(!before.some((v) => v.name === newName), "pending submission absent from public list");
      const health = await (await api.get("/api/health")).json();
      check(health.venues === seed.length && health.pendingSubmissions === 1, `health ${JSON.stringify(health)}`);

      check((await api.get("/api/admin/submissions")).status() === 401, "admin queue requires passcode");
      const queue = await (await api.get("/api/admin/submissions", { headers: { "x-admin-passcode": ADMIN_PASS } })).json();
      const pending = queue.submissions.find((s) => s.name === newName);
      check(pending?.moderationStatus === "pending", "submission appears in pending queue");

      await page.goto(`${BASE}/admin`);
      await page.getByTestId("admin-unlock").waitFor();
      await page.getByTestId("admin-passcode").fill(ADMIN_PASS);
      await ui.click(page.getByTestId("admin-unlock-button"), 800);
      const card = page.getByTestId("admin-submission").filter({ hasText: newName });
      await card.waitFor();
      await page.screenshot({ path: path.join(OUT, "10b-admin-pending.png") });
      await ui.click(card.getByTestId("admin-approve"), 800);
      await waitFor(async () => (await page.getByTestId("admin-submission").filter({ hasText: newName }).count()) === 0, "approved card leaves pending tab");

      await page.goto(BASE);
      await page.getByTestId("venue-card").first().waitFor();
      await armMap(page);

      const all = (await (await api.get("/api/venues")).json()).venues;
      check(all.length === seed.length + 1, `API should list 30 venues after approval, got ${all.length}`);
      const created = all.find((v) => v.name === newName);
      check(created?.origin === "community" && created.city === "Waco", "API stores the community venue");
      check(Math.abs(created.lat - 31.55) < 0.2 && Math.abs(created.lng + 97.14) < 0.3, `pin lands in Waco (geocoded address or city-center fallback): ${created.lat},${created.lng}`);
      check(
        created.beginnerLesson === true && created.musicType === "live_band" && created.lessonNotes === "Drop-in, no partner needed",
        `lesson + music stored: ${JSON.stringify({ beginnerLesson: created.beginnerLesson, musicType: created.musicType })}`,
      );
      check(created.website === "https://heartoftexasswing.example.org", `website normalised: ${created.website}`);
      check(created.youtubeVideos.length === 1, "clip stored");
      check(created.schedule.daysOfWeek.join() === "3" && created.schedule.socialTime === "8:15 PM – 11:00 PM", `schedule ${JSON.stringify(created.schedule)}`);
      newId = created.id;
    });

    await step("Approved dance survives a reload and shows up in date searches", async () => {
      await page.reload();
      await page.getByTestId("venue-card").first().waitFor();
      await armMap(page);
      check((await ui.count()) === seed.length + 1, "30 swing nights after reload");
      await ui.type(page.getByTestId("search"), "Waco");
      await ui.pause(400);
      check((await ui.ids()).includes(newId), "new venue in search results");
      check(await ui.card(newId).getByTestId("community-badge").isVisible(), "card keeps Community Submitted badge");
      await ui.click(page.getByTestId("range-picker-button"), 300);
      await ui.click(page.getByTestId("range-popover").getByRole("button", { name: "Next 7 days" }), 700);
      const chip = await ui.card(newId).getByTestId("date-chip").innerText();
      check(chip.includes("Wed Dec 23 · 8:15 PM"), `new venue chip "${chip}"`);
      await page.screenshot({ path: path.join(OUT, "11-submitted-after-reload.png") });
      await ui.pause(800);
    });

    videoPath = (await page.video()?.path()) ?? null;
    await context.close();

    /* ------------------------------------------------------ Friday weekend */
    await step("This weekend on a Friday spans Fri–Sun (independent schedule cross-check)", async () => {
      const ctx = await browser.newContext({ viewport: DESKTOP });
      await ctx.clock.install({ time: FRIDAY_NOON });
      const p = await ctx.newPage();
      watch(p, "friday");
      const fui = actions(p);
      await p.goto(BASE);
      await p.getByTestId("venue-card").first().waitFor();
      await p.getByRole("button", { name: "This weekend" }).click();
      await p.waitForTimeout(300);
      const venues = (await (await api.get("/api/venues")).json()).venues;
      const expected = expectedWindow(venues, "2026-12-18", "2026-12-20");
      check((await fui.count()) === expected.confirmed.length, `weekend confirmed: expected ${expected.confirmed.length}, got ${await fui.count()}`);
      check((await fui.possibleCount()) === expected.possible.length, "weekend possible count");
      equalSets(await fui.ids(), [...expected.confirmed, ...expected.possible], "Friday weekend list");
      await p.getByRole("button", { name: "Tonight", exact: true }).click();
      await p.waitForTimeout(300);
      const tonight = expectedWindow(venues, "2026-12-18", "2026-12-18");
      equalSets(await fui.ids(), [...tonight.confirmed, ...tonight.possible], "Friday tonight list");
      await p.screenshot({ path: path.join(OUT, "12-friday-weekend.png") });
      await ctx.close();
    });

    /* ------------------------------------------------------------- mobile */
    await step("Mobile: list / map tabs, metro clusters, and the venue sheet", async () => {
      const ctx = await browser.newContext({ viewport: MOBILE, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
      await ctx.clock.install({ time: SUNDAY_NOON });
      const p = await ctx.newPage();
      watch(p, "mobile");
      await p.goto(BASE);
      await p.getByTestId("venue-card").first().waitFor();
      await armMap(p);
      check(await p.getByTestId("tab-list").isVisible(), "tab bar visible on mobile");
      await p.screenshot({ path: path.join(OUT, "13-mobile-list.png") });
      await p.getByTestId("tab-map").tap();
      await mapIdle(p);
      await p.waitForTimeout(800);
      const bubbles = await p.$$eval(".sm-cluster__label", (els) => els.length);
      check(bubbles === 9, `mobile metro bubbles ${bubbles}`);
      await p.screenshot({ path: path.join(OUT, "14-mobile-map.png") });
      await p.getByTestId("tab-list").tap();
      await p.getByTestId("venue-card").first().getByRole("button").first().tap();
      await p.getByTestId("venue-detail").waitFor();
      await p.waitForTimeout(500);
      await p.screenshot({ path: path.join(OUT, "15-mobile-detail.png") });
      await ctx.close();
    });

    check(problems.length === 0, `browser errors:\n${problems.join("\n")}`);
    passed = true;
  } finally {
    await browser.close();
    await api.dispose();
    server.child.kill("SIGTERM");
    await rm(dataDir, { recursive: true, force: true });
    if (videoPath) {
      const target = path.join(OUT, passed ? "swingmap-e2e-walkthrough.webm" : "swingmap-e2e-failed.webm");
      await copyFile(videoPath, target);
      console.log(`\nVideo: ${target}`);
    }
    for (const f of await readdir(videoDir).catch(() => [])) await rm(path.join(videoDir, f), { force: true });
    await rm(videoDir, { recursive: true, force: true });
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed${problems.length ? `, ${problems.length} browser errors` : ""}`);
  console.log(`Screenshots: ${OUT}`);
  if (failed.length || problems.length) process.exitCode = 1;
}

main().catch((error) => {
  if (!results.some((r) => !r.ok)) console.error(error);
  process.exitCode = 1;
});
