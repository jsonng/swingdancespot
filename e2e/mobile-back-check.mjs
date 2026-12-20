import { chromium } from "playwright";
const BASE = process.env.BASE ?? "https://easier-tee-ping-gap.trycloudflare.com";
const browser = await chromium.launch({ headless: true, executablePath: "/usr/bin/google-chrome" });
const errors = [];
const out = {};

async function backHit(page) {
  return page.evaluate(() => {
    const btn = document.querySelector('[data-testid="close-detail"]');
    if (!btn) return { found: false };
    const r = btn.getBoundingClientRect();
    const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const header = document.querySelector("header");
    return {
      found: true,
      text: btn.textContent.trim(),
      rect: { x: Math.round(r.left), y: Math.round(r.top), w: Math.round(r.width), h: Math.round(r.height) },
      hitIsButton: !!el && (el === btn || btn.contains(el)),
      hitTag: el ? el.tagName + (el.closest("header") ? " (in header)" : "") : null,
      headerCovers: !!el && !!header && header.contains(el),
      border: getComputedStyle(btn).borderTopWidth + " " + getComputedStyle(btn).borderTopStyle,
    };
  });
}

const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
mobile.on("console", (m) => { if (m.type() === "error") errors.push("mobile console: " + m.text()); });
mobile.on("pageerror", (e) => errors.push("mobile pageerror: " + e.message));
await mobile.goto(BASE, { waitUntil: "networkidle" });
await mobile.waitForSelector('[data-testid="venue-card"]');

// From List tab
await mobile.locator('[data-testid="venue-card"]').first().click();
await mobile.waitForSelector('[data-testid="venue-detail"]');
await mobile.waitForTimeout(400);
out.listTab = await backHit(mobile);
await mobile.screenshot({ path: "/workspace/swingdancespot-mobile-detail-back.png" });
await mobile.locator('[data-testid="close-detail"]').click();
await mobile.waitForTimeout(500);
out.listTabBackClosed = (await mobile.locator('[data-testid="venue-detail"]').count()) === 0;
out.listTabAfterCloseShowsList = (await mobile.locator('[data-testid="venue-card"]').count()) > 0;

// Browser back (phone gesture) from list
await mobile.locator('[data-testid="venue-card"]').first().click();
await mobile.waitForSelector('[data-testid="venue-detail"]');
await mobile.goBack();
await mobile.waitForTimeout(500);
out.listTabBrowserBackClosed = (await mobile.locator('[data-testid="venue-detail"]').count()) === 0;
out.stillOnSite = mobile.url().startsWith(BASE);

// From Map tab: tap a marker
await mobile.click('[data-testid="tab-map"]');
await mobile.waitForTimeout(1500);
const markers = mobile.locator(".leaflet-marker-icon");
out.mapMarkers = await markers.count();
let opened = false;
for (let i = 0; i < out.mapMarkers && !opened; i++) {
  try {
    await markers.nth(i).click({ timeout: 2000 });
    await mobile.waitForSelector('[data-testid="venue-detail"]', { timeout: 1500 });
    opened = true;
    // If a cluster was clicked instead, detail may not open; check
  } catch { /* cluster or overlap; try next */ }
}
out.mapTabOpenedDetail = opened;
if (opened) {
  await mobile.waitForTimeout(400);
  out.mapTab = await backHit(mobile);
  await mobile.screenshot({ path: "/workspace/swingdancespot-mobile-detail-back-from-map.png" });
  await mobile.locator('[data-testid="close-detail"]').click();
  await mobile.waitForTimeout(500);
  out.mapTabBackClosed = (await mobile.locator('[data-testid="venue-detail"]').count()) === 0;
  out.mapTabStillOnMap = await mobile.locator('[data-testid="tab-map"]').getAttribute("aria-selected");
}

// Desktop sanity: detail still in sidebar, back button present
const desk = await browser.newPage({ viewport: { width: 1366, height: 850 } });
desk.on("console", (m) => { if (m.type() === "error") errors.push("desktop console: " + m.text()); });
desk.on("pageerror", (e) => errors.push("desktop pageerror: " + e.message));
await desk.goto(BASE, { waitUntil: "networkidle" });
await desk.waitForSelector('[data-testid="venue-card"]');
await desk.locator('[data-testid="venue-card"]').first().click();
await desk.waitForSelector('[data-testid="venue-detail"]');
out.desktop = await backHit(desk);
const dr = await desk.locator('[data-testid="venue-detail"]').boundingBox();
out.desktopDetailBox = dr;

console.log(JSON.stringify({ out, errors }, null, 2));
await browser.close();
