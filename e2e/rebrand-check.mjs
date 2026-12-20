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
async function layout(page) {
  return page.evaluate(() => {
    const header = document.querySelector("header");
    const logoLink = header.querySelector('a[aria-label$="home"]');
    const word = logoLink.querySelector("span > span");
    const contact = header.querySelector('[data-testid="open-contact"]');
    const submit = header.querySelector('[data-testid="open-submit"]');
    const r = (el) => { const b = el.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom) }; };
    const wr = word.getBoundingClientRect();
    const range = document.createRange(); range.selectNodeContents(word);
    return {
      vw: innerWidth, docScrollW: document.documentElement.scrollWidth,
      word: word.textContent, wordFont: getComputedStyle(word).fontSize,
      wordBox: r(word), textW: Math.round(range.getBoundingClientRect().width), wordClientW: word.clientWidth, wordScrollW: word.scrollWidth,
      logo: r(logoLink), contact: r(contact), submit: r(submit),
      sameRow: Math.abs(r(logoLink).t - r(contact).t) < 30 && r(submit).l >= r(contact).r,
      contactAfterLogo: r(contact).l >= r(logoLink).r,
      logoImg: logoLink.querySelector("img").getAttribute("src"), logoAlt: logoLink.querySelector("img").alt,
      title: document.title,
    };
  });
}
const d = await browser.newPage({ viewport: { width: 1280, height: 800 } }); wire(d, "desktop");
await d.goto(BASE, { waitUntil: "networkidle" }); await d.waitForTimeout(800);
out.desktop = await layout(d);
await d.screenshot({ path: "/workspace/swingdancespot-desktop.png" });
const hb = await d.locator("header").boundingBox();
await d.screenshot({ path: "/workspace/swingdancespot-header.png", clip: { x: 0, y: 0, width: 700, height: Math.ceil(hb.height) } });

for (const w of [390, 360, 320]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const m = await ctx.newPage(); wire(m, "mobile" + w);
  await m.goto(BASE, { waitUntil: "networkidle" }); await m.waitForTimeout(800);
  out["mobile" + w] = await layout(m);
  const mh = await m.locator("header").boundingBox();
  await m.screenshot({ path: `/workspace/swingdancespot-mobile-${w}-header.png`, clip: { x: 0, y: 0, width: w, height: Math.ceil(mh.height) } });
  if (w === 390) await m.screenshot({ path: "/workspace/swingdancespot-mobile-390.png" });
  await ctx.close();
}
const a = await browser.newPage({ viewport: { width: 1280, height: 800 } }); wire(a, "admin");
await a.goto(BASE + "/admin", { waitUntil: "networkidle" }); await a.waitForTimeout(500);
out.admin = { title: await a.title(), h1: await a.locator("h1").first().textContent() };
await a.screenshot({ path: "/workspace/swingdancespot-admin.png" });
const am = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }); wire(am, "adminMobile");
await am.goto(BASE + "/admin", { waitUntil: "networkidle" }); await am.waitForTimeout(500);
out.adminMobile = { scrollW: await am.evaluate(() => document.documentElement.scrollWidth), h1: await am.locator("h1").first().textContent() };
await am.screenshot({ path: "/workspace/swingdancespot-admin-mobile.png" });
out.errors = errors;
console.log(JSON.stringify(out, null, 1));
await browser.close();
