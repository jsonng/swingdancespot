import { chromium } from "playwright";
const base = "http://127.0.0.1:3000";
const browser = await chromium.launch({ executablePath: "/usr/bin/google-chrome" });
const log = (...a) => console.log(...a);
async function overflow(page) {
  return page.evaluate(() => ({ sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, bsw: document.body.scrollWidth }));
}
for (const [name, vp] of [["mobile", { width: 390, height: 844 }], ["desktop", { width: 1280, height: 800 }]]) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, isMobile: name === "mobile", hasTouch: name === "mobile" });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(String(e)));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  // Header link -> /stats via pushState
  await page.goto(base + "/", { waitUntil: "networkidle" });
  const statsLink = page.locator('[data-testid="open-stats"]:visible, [data-testid="open-stats-mobile"]:visible');
  log(name, "header stats visible", await statsLink.isVisible(), "text:", JSON.stringify((await statsLink.innerText()).trim()));
  log(name, "home overflow", await overflow(page));
  await page.screenshot({ path: "/workspace/swingdancespot-stats-home-" + name + ".png" });
  await statsLink.click();
  await page.waitForSelector('[data-testid="stats-page"]');
  log(name, "after click url", page.url());
  await page.goBack();
  await page.waitForTimeout(400);
  log(name, "after back url", page.url(), "stats visible?", await page.locator('[data-testid="stats-page"]').count());
  await page.goForward();
  await page.waitForTimeout(400);
  log(name, "after forward url", page.url(), "stats visible?", await page.locator('[data-testid="stats-page"]').count());

  await page.goto(base + "/stats", { waitUntil: "networkidle" });
  await page.waitForSelector('[data-testid="leaderboard"] [data-testid="scene-row"]');
  log(name, "subtitle:", (await page.locator('[data-testid="stats-subtitle"]').innerText()).replace(/\s+/g, " "));
  log(name, "direct overflow", await overflow(page));
  const rows = page.locator('[data-testid="leaderboard"] [data-testid="scene-row"]');
  log(name, "metro rows", await rows.count(), "first:", (await rows.first().innerText()).replace(/\s+/g, " "));
  await rows.first().locator("button").first().click();
  log(name, "pillars shown", await page.locator('[data-testid="pillar-breakdown"] > div').count());
  await page.screenshot({ path: "/workspace/swingdancespot-stats-" + name + ".png" });
  await page.screenshot({ path: "/workspace/swingdancespot-stats-" + name + "-full.png", fullPage: true });

  await page.click('[data-testid="sort-live"]');
  log(name, "live top:", (await rows.first().innerText()).replace(/\s+/g, " "));
  await page.click('[data-testid="sort-small"]');
  log(name, "small rows", await rows.count(), "top:", (await rows.first().innerText()).replace(/\s+/g, " "));
  await page.click('[data-testid="sort-nights"]');
  log(name, "nights top:", (await rows.first().innerText()).replace(/\s+/g, " "));
  await page.click('[data-testid="sort-overall"]');
  log(name, "emerging chips", await page.locator('[data-testid="emerging"] li').count());

  await page.click('[data-testid="stats-tab-states"]');
  log(name, "state rows", await rows.count(), "statewide badges", await page.locator('[data-testid="coverage-statewide"]').count(), "major", await page.locator('[data-testid="coverage-major"]').count());
  log(name, "states top:", (await rows.first().innerText()).replace(/\s+/g, " "));
  await page.screenshot({ path: "/workspace/swingdancespot-stats-" + name + "-states.png" });
  log(name, "states overflow", await overflow(page));

  await page.click('a[href="#methodology"]');
  await page.waitForTimeout(600);
  const meth = await page.locator("#methodology").boundingBox();
  log(name, "methodology top after jump", meth && Math.round(meth.y), "has text", (await page.locator("#methodology").innerText()).includes("Major Metro Only"));

  // Browse venues from a metro row
  await page.click('[data-testid="stats-tab-metros"]');
  const austin = rows.filter({ hasText: "Austin" }).first();
  await austin.locator("button").first().click();
  const href = await page.locator('[data-testid="browse-scene"]').getAttribute("href");
  await page.click('[data-testid="browse-scene"]');
  await page.waitForLoadState("networkidle");
  await page.waitForTimeout(800);
  log(name, "browse href", href, "landed", page.url());
  const body = await page.locator("body").innerText();
  log(name, "list mentions Austin filter:", /Austin/.test(body), "stats page?", await page.locator('[data-testid="stats-page"]').count());
  await page.screenshot({ path: "/workspace/swingdancespot-stats-" + name + "-browse.png" });

  // DC cross-state browse
  await page.goto(base + "/?metro=Washington%2C+DC&view=list", { waitUntil: "networkidle" });
  await page.waitForTimeout(800);
  const dcText = await page.locator("body").innerText();
  log(name, "DC browse url", page.url(), "Glen Echo/DC mentions", (dcText.match(/Washington, DC|Glen Echo|MD|VA/g) || []).length);
  await page.screenshot({ path: "/workspace/swingdancespot-stats-" + name + "-dc.png" });

  // Submit modal
  await page.goto(base + "/stats", { waitUntil: "networkidle" });
  await page.click('[data-testid="stats-cta-submit"]');
  await page.waitForTimeout(400);
  log(name, "submit dialog", await page.locator('[role="dialog"]').count());
  log(name, "errors", errors);
  await ctx.close();
}
await browser.close();
