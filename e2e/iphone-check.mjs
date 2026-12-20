import { chromium, devices } from "playwright";
const BASE = process.env.BASE ?? "https://easier-tee-ping-gap.trycloudflare.com";
const browser = await chromium.launch({ headless: true, executablePath: "/usr/bin/google-chrome" });
const errors = [];
const out = { profile: "iPhone 13 (Playwright device descriptor, Chromium mobile emulation; WebKit not installed)" };
const iphone = devices["iPhone 13"];
const page = await browser.newPage({ ...iphone, viewport: { width: 390, height: 844 } });
out.viewport = page.viewportSize();
out.userAgent = await page.evaluate(() => navigator.userAgent).catch(() => null);
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
await page.goto(BASE, { waitUntil: "networkidle" });
out.userAgent = await page.evaluate(() => navigator.userAgent);
out.touch = await page.evaluate(() => navigator.maxTouchPoints);

async function check(label) {
  await page.waitForSelector('[data-testid="venue-detail"]');
  await page.waitForTimeout(400);
  out[label] = await page.evaluate(() => {
    const btn = document.querySelector('[data-testid="close-detail"]');
    const detail = document.querySelector('[data-testid="venue-detail"]');
    const header = document.querySelector("header");
    const r = btn.getBoundingClientRect();
    const el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    const top = document.elementFromPoint(window.innerWidth / 2, 5);
    const cs = getComputedStyle(btn);
    return {
      backVisible: r.width > 0 && r.height > 0 && cs.visibility !== "hidden",
      backText: btn.innerText.trim(),
      elementFromPointHitsBack: !!el && (el === btn || btn.contains(el)),
      headerCoversBack: !!el && header.contains(el),
      topOfScreenIsDetail: !!top && detail.contains(top),
      detailAboveHeader: Number(getComputedStyle(detail.closest("section")).zIndex) > Number(getComputedStyle(header).zIndex),
    };
  });
}

// List tab
await page.waitForSelector('[data-testid="venue-card"]');
await page.locator('[data-testid="venue-card"]').first().tap();
await check("fromList");
await page.screenshot({ path: "/workspace/swingdancespot-mobile-detail.png" });
await page.locator('[data-testid="close-detail"]').tap();
await page.waitForTimeout(500);
out.listBackTapClosed = (await page.locator('[data-testid="venue-detail"]').count()) === 0;

// Map tab
await page.locator('[data-testid="tab-map"]').tap();
await page.waitForTimeout(1500);
const markers = page.locator(".leaflet-marker-icon");
let opened = false;
for (let i = 0; i < (await markers.count()) && !opened; i++) {
  try {
    await markers.nth(i).tap({ timeout: 2000 });
    await page.waitForSelector('[data-testid="venue-detail"]', { timeout: 1500 });
    opened = true;
  } catch {}
}
out.mapOpened = opened;
if (opened) {
  await check("fromMap");
  await page.screenshot({ path: "/workspace/swingdancespot-mobile-detail-map.png" });
  await page.locator('[data-testid="close-detail"]').tap();
  await page.waitForTimeout(500);
  out.mapBackTapClosed = (await page.locator('[data-testid="venue-detail"]').count()) === 0;
}

// Bands on iPhone: search Golden Hour Quartet and Bands tab
await page.locator('[data-testid="tab-list"]').tap();
await page.fill('[data-testid="search"]', "Golden Hour Quartet");
await page.waitForTimeout(500);
out.iphoneSearch = await page.locator('[data-testid="venue-card"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-venue-id")));
await page.fill('[data-testid="search"]', "");
await page.locator('[data-testid="view-bands"]').tap();
await page.waitForSelector('[data-testid="band-card"]');
out.iphoneBandCards = await page.locator('[data-testid="band-card"]').count();
await page.screenshot({ path: "/workspace/swingdancespot-bands-view-iphone.png" });

console.log(JSON.stringify({ out, errors }, null, 2));
await browser.close();
