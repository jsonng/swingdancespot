import { chromium } from "playwright";
const base = "https://easier-tee-ping-gap.trycloudflare.com";
const browser = await chromium.launch({ headless: true, executablePath: "/usr/bin/google-chrome" });
const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const page = await ctx.newPage();
const errors = [];
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
const api = [];
page.on("response", (r) => { if (r.url().includes("/api/")) api.push(r.status() + " " + new URL(r.url()).pathname + new URL(r.url()).search); });
await page.goto(base + "/admin", { waitUntil: "networkidle" });
await page.waitForTimeout(1500);
const tabs = await page.locator('[role="tab"]').allInnerTexts();
const unlockForms = await page.locator('[data-testid="admin-unlock"], [data-testid="admin-passcode"]').count();
const lockBtns = await page.getByRole("button", { name: /Lock|Sign out/i }).count();
const bodyText = (await page.locator("body").innerText()).slice(0, 600);
const storage = await page.evaluate(() => ({ ls: Object.keys(localStorage), ss: Object.keys(sessionStorage) }));
const cookies = await ctx.cookies();
const direct = {};
for (const p of ["/api/admin/venues", "/api/admin/contact", "/api/admin/status"]) {
  const r = await ctx.request.get(base + p);
  direct[p] = r.status();
}
await page.screenshot({ path: "/workspace/swingdancespot-backup/admin-desktop.png", fullPage: true });
// mobile fresh context
const m = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
const mp = await m.newPage();
mp.on("pageerror", (e) => errors.push("mobile pageerror: " + e.message));
await mp.goto(base + "/admin", { waitUntil: "networkidle" });
await mp.waitForTimeout(1000);
const mtabs = await mp.locator('[role="tab"]').allInnerTexts();
const munlock = await mp.locator('[data-testid="admin-unlock"]').count();
await mp.screenshot({ path: "/workspace/swingdancespot-backup/admin-mobile.png", fullPage: true });
console.log(JSON.stringify({ tabs, unlockForms, lockBtns, storage, cookies: cookies.length, direct, api, errors, mtabs, munlock, bodyText }, null, 1));
await browser.close();
