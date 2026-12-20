import { chromium } from "playwright";
const BASE = "https://easier-tee-ping-gap.trycloudflare.com";
const browser = await chromium.launch({ headless: true, executablePath: "/usr/bin/google-chrome" });
const errors = [];
const out = {};
function wire(page, tag) {
  page.on("console", (m) => { if (m.type() === "error") errors.push(tag + " console: " + m.text()); });
  page.on("pageerror", (e) => errors.push(tag + " pageerror: " + e.message));
  page.on("response", (r) => { if (r.status() >= 400) errors.push(tag + " http " + r.status() + " " + r.url()); });
}
const mapInfo = (page) => page.evaluate(() => ({
  zoom: window.__swingmap?.getZoom(),
  clusters: document.querySelectorAll(".sds-cluster").length,
  clusterCounts: [...document.querySelectorAll(".sds-cluster span")].map((e) => e.textContent),
  pins: document.querySelectorAll(".sm-pin").length,
}));

for (const [tag, vp] of [["desktop", { width: 1280, height: 800 }], ["mobile", { width: 390, height: 844 }]]) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, isMobile: tag === "mobile", hasTouch: tag === "mobile" });
  const page = await ctx.newPage();
  wire(page, tag);
  await page.goto(BASE + "/", { waitUntil: "networkidle" });
  await page.waitForTimeout(2500);
  const o = {};
  o.title = await page.title();
  o.subtitle = await page.locator("header").getByText("Swing dancing across the USA").innerText().catch(() => null);
  o.stateOptions = await page.getByTestId("state-select").locator("option").allInnerTexts();
  o.metros = await page.locator('[data-testid^="metro-"]').allInnerTexts();
  o.nearMe = await page.getByTestId("near-me").isVisible();
  o.heading = await page.getByTestId("result-heading").innerText();
  o.cards = await page.getByTestId("venue-card").count();
  o.firstCardLoc = await page.getByTestId("venue-card").first().locator("p").first().innerText();
  if (tag === "mobile") { await page.getByTestId("tab-map").click(); await page.waitForTimeout(1500); }
  o.mapInitial = await mapInfo(page);
  o.overflow = await page.evaluate(() => ({ doc: document.documentElement.scrollWidth, body: document.body.scrollWidth, vw: innerWidth }));
  o.headerRects = await page.evaluate(() => [...document.querySelectorAll('header a[aria-label$="home"], [data-testid="open-contact"], [data-testid="open-submit"]')].map((e) => { const b = e.getBoundingClientRect(); return [Math.round(b.left), Math.round(b.right), Math.round(b.top), Math.round(b.bottom)]; }));
  await page.screenshot({ path: "/workspace/swingdancespot-usa-" + tag + ".png" });
  if (tag === "mobile") { await page.getByTestId("tab-list").click(); await page.waitForTimeout(800); await page.screenshot({ path: "/workspace/swingdancespot-usa-mobile-list.png" }); }

  // Metro chip -> Austin
  if (tag === "mobile") { await page.getByTestId("tab-list").click(); }
  await page.locator('[data-testid^="metro-TX-austin"]').click();
  await page.waitForTimeout(1800);
  o.afterAustin = { heading: await page.getByTestId("result-heading").innerText(), cards: await page.getByTestId("venue-card").count(), map: await mapInfo(page) };
  await page.getByTestId("state-select").selectOption("");
  await page.waitForTimeout(1500);

  // Submit modal states
  if (tag === "desktop") {
    await page.getByTestId("open-submit").click();
    await page.waitForTimeout(600);
    o.submitStates = await page.getByTestId("submit-state").locator("option").count();
    await page.keyboard.press("Escape");
    await page.waitForTimeout(400);
    // Near me with denied geolocation -> graceful toast
    await page.getByTestId("near-me").click();
    await page.waitForTimeout(1500);
    o.nearMeDeniedToast = await page.locator("body").innerText().then((t) => (t.match(/Location[^\n]*/)||[])[0] ?? null);
    // bands
    await page.getByRole("tab", { name: /Bands/ }).first().click().catch(() => {});
    await page.waitForTimeout(800);
    o.bandLoc = await page.getByTestId("band-card").first().innerText().then((t) => t.split("\n").slice(0, 3)).catch(() => null);
  }
  out[tag] = o;
  await ctx.close();
}
const admin = await browser.newPage();
const ar = await admin.goto(BASE + "/admin", { waitUntil: "networkidle" });
out.admin = { status: ar.status(), passcodePrompt: await admin.locator('input[type="password"]').count() };
const health = await (await fetch(BASE + "/api/health")).json();
const regions = await (await fetch(BASE + "/api/regions")).json();
out.health = health; out.regions = { total: regions.totalVenues, states: regions.states.map((s) => [s.code, s.count]) };
out.errors = errors;
console.log(JSON.stringify(out, null, 1));
await browser.close();
