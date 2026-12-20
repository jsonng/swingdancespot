import { chromium, devices } from "playwright";
const BASE = "https://easier-tee-ping-gap.trycloudflare.com";
const browser = await chromium.launch({ headless: true, executablePath: "/usr/bin/google-chrome" });
const errors = [];
const out = {};

async function wire(page, tag) {
  page.on("console", (m) => { if (m.type() === "error") errors.push(tag + " console: " + m.text()); });
  page.on("pageerror", (e) => errors.push(tag + " pageerror: " + e.message));
}
async function headerLayout(page) {
  return page.evaluate(() => {
    const ids = ["open-contact", "open-submit", "search"];
    const r = {};
    for (const id of ids) { const b = document.querySelector('[data-testid="' + id + '"]')?.getBoundingClientRect(); r[id] = b ? { x: Math.round(b.x), y: Math.round(b.y), w: Math.round(b.width), right: Math.round(b.right) } : null; }
    r.scrollW = document.documentElement.scrollWidth; r.innerW = window.innerWidth;
    r.headerH = Math.round(document.querySelector("header").getBoundingClientRect().height);
    return r;
  });
}

// Desktop
const d = await browser.newPage({ viewport: { width: 1366, height: 850 } });
await wire(d, "desktop");
await d.goto(BASE, { waitUntil: "networkidle" });
await d.waitForSelector('[data-testid="venue-card"]');
out.desktopHeader = await headerLayout(d);
await d.screenshot({ path: "/workspace/swingdancespot-contact-desktop-header.png" });
await d.click('[data-testid="open-contact"]');
await d.waitForSelector('[data-testid="contact-modal"]');
const dlg = await d.locator('[role="dialog"]').boundingBox();
out.desktopDialog = dlg;
const topEl = await d.evaluate(() => { const e = document.elementFromPoint(window.innerWidth / 2, 20); return e?.closest('[data-testid="contact-modal"]') ? "modal" : e?.tagName; });
out.desktopTopAt20 = topEl;
await d.screenshot({ path: "/workspace/swingdancespot-contact-modal.png" });
// validation
await d.click('[data-testid="contact-send"]');
out.desktopValidation = await d.locator('[data-testid="contact-modal"]').innerText();
await d.keyboard.press("Escape");
await d.waitForTimeout(300);
out.escapeClosed = (await d.locator('[data-testid="contact-modal"]').count()) === 0;
await d.click('[data-testid="open-contact"]');
await d.mouse.click(10, 400);
await d.waitForTimeout(300);
out.backdropClosed = (await d.locator('[data-testid="contact-modal"]').count()) === 0;

// submit via UI
await d.click('[data-testid="open-contact"]');
await d.fill('[data-testid="contact-name"]', "SwingDanceSpot QA Test");
await d.fill('[data-testid="contact-email"]', "qa-test@example.com");
await d.selectOption('[data-testid="contact-topic"]', "bug");
await d.fill('[data-testid="contact-message"]', "Automated test message for the new contact form. Safe to delete.");
const resp = d.waitForResponse((r) => r.url().includes("/api/contact") && r.request().method() === "POST");
await d.click('[data-testid="contact-send"]');
const res = await resp;
out.submitStatus = res.status();
out.submitBody = await res.json();
await d.waitForSelector('[data-testid="contact-success"]');
out.successText = await d.locator('[data-testid="contact-success"]').innerText();
await d.screenshot({ path: "/workspace/swingdancespot-contact-success.png" });
await d.click('[data-testid="contact-modal"] button[aria-label="Close"]');

// Mobile 390x844
const m = await browser.newPage({ ...devices["iPhone 13"], viewport: { width: 390, height: 844 } });
await wire(m, "mobile");
await m.goto(BASE, { waitUntil: "networkidle" });
await m.waitForSelector('[data-testid="venue-card"]');
out.mobileHeader = await headerLayout(m);
await m.screenshot({ path: "/workspace/swingdancespot-contact-mobile-header.png" });
await m.click('[data-testid="open-contact"]');
await m.waitForSelector('[data-testid="contact-modal"]');
out.mobileTopAt10 = await m.evaluate(() => { const e = document.elementFromPoint(195, 10); return e?.closest('[data-testid="contact-modal"]') ? "modal" : e?.outerHTML?.slice(0, 80); });
out.mobileDialog = await m.locator('[role="dialog"]').boundingBox();
out.mobileZ = await m.locator('[data-testid="contact-modal"]').evaluate((e) => getComputedStyle(e).zIndex);
await m.waitForTimeout(500);
await m.screenshot({ path: "/workspace/swingdancespot-contact-modal-mobile.png" });
await m.click('[data-testid="contact-modal"] button[aria-label="Close"]');
await m.waitForTimeout(300);
out.mobileCloseX = (await m.locator('[data-testid="contact-modal"]').count()) === 0;
out.errors = errors;
console.log(JSON.stringify(out, null, 2));
await browser.close();
