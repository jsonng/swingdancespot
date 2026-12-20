import { chromium } from "playwright";
const BASE = process.env.BASE ?? "https://easier-tee-ping-gap.trycloudflare.com";
const browser = await chromium.launch({ headless: true, executablePath: "/usr/bin/google-chrome" });
const errors = [];
const out = {};

// Desktop: search + bands tab
const page = await browser.newPage({ viewport: { width: 1366, height: 850 } });
page.on("console", (m) => { if (m.type() === "error") errors.push("console: " + m.text()); });
page.on("pageerror", (e) => errors.push("pageerror: " + e.message));
await page.goto(BASE, { waitUntil: "networkidle" });
await page.waitForSelector('[data-testid="venue-card"]');
out.initialCards = await page.locator('[data-testid="venue-card"]').count();
out.toggle = await page.locator('[data-testid="view-venues"]').innerText() + " | " + await page.locator('[data-testid="view-bands"]').innerText();
await page.fill('[data-testid="search"]', "Golden Hour Quartet");
await page.waitForTimeout(500);
out.searchCards = await page.locator('[data-testid="venue-card"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-venue-id")));
out.searchCardBands = await page.locator('[data-testid="card-bands"]').allInnerTexts();
await page.locator('[data-testid="venue-card"]').first().click();
await page.waitForSelector('[data-testid="venue-detail"]');
out.detailBands = await page.locator('[data-testid="detail-bands"]').innerText().catch(() => null);
await page.keyboard.press("Escape");
await page.fill('[data-testid="search"]', "");
await page.click('[data-testid="view-bands"]');
await page.waitForSelector('[data-testid="band-card"]');
out.bandCards = await page.locator('[data-testid="band-card"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-band-id")));
await page.fill('[data-testid="search"]', "cowtown");
await page.waitForTimeout(400);
out.bandsSearchCowtown = await page.locator('[data-testid="band-card"]').count();
await page.fill('[data-testid="search"]', "");
await page.screenshot({ path: "/workspace/swingdancespot-bands-view.png" });

// Filter map by band (Hot Club of Cowtown)
const cowtown = page.locator('[data-band-id="hot-club-of-cowtown"]');
await cowtown.locator('[data-testid="filter-by-band"]').click();
await page.waitForSelector('[data-testid="active-band-filter"]');
out.bandFilterPill = await page.locator('[data-testid="active-band-filter"]').innerText();
out.bandFilteredCards = await page.locator('[data-testid="venue-card"]').evaluateAll((els) => els.map((e) => e.getAttribute("data-venue-id")));
await page.click('[data-testid="clear-band"]');
await page.waitForTimeout(300);
out.afterClearBand = await page.locator('[data-testid="venue-card"]').count();

// Gig link opens venue
await page.click('[data-testid="view-bands"]');
await page.locator('[data-band-id="golden-hour-quartet"] [data-testid="gig-venue-link"]').click();
await page.waitForSelector('[data-testid="venue-detail"]');
out.gigOpened = await page.locator('[data-testid="venue-detail"]').getAttribute("aria-label");
await page.goBack();
await page.waitForTimeout(500);
out.browserBackClosedDetail = (await page.locator('[data-testid="venue-detail"]').count()) === 0;
out.stillOnSiteAfterBack = page.url().startsWith(BASE);

// Mobile back button + history
const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
mobile.on("console", (m) => { if (m.type() === "error") errors.push("mobile console: " + m.text()); });
mobile.on("pageerror", (e) => errors.push("mobile pageerror: " + e.message));
await mobile.goto(BASE, { waitUntil: "networkidle" });
await mobile.waitForSelector('[data-testid="venue-card"]');
await mobile.locator('[data-testid="venue-card"]').first().click();
await mobile.waitForSelector('[data-testid="close-detail"]');
const back = mobile.locator('[data-testid="close-detail"]');
out.mobileBackText = await back.innerText();
out.mobileBackClass = await back.getAttribute("class");
await mobile.screenshot({ path: "/workspace/swingdancespot-mobile-detail-back.png" });
await mobile.goBack();
await mobile.waitForTimeout(500);
out.mobileBrowserBackClosed = (await mobile.locator('[data-testid="venue-detail"]').count()) === 0;
out.mobileStillOnSite = mobile.url().startsWith(BASE);
await mobile.locator('[data-testid="venue-card"]').first().click();
await mobile.waitForSelector('[data-testid="close-detail"]');
await back.click();
await mobile.waitForTimeout(500);
out.mobileBackButtonClosed = (await mobile.locator('[data-testid="venue-detail"]').count()) === 0;
out.mobileHistoryLen = await mobile.evaluate(() => history.length);
await mobile.goBack().catch(() => {});
await mobile.waitForTimeout(500);
out.mobileUrlAfterSecondBack = mobile.url();

console.log(JSON.stringify({ out, errors }, null, 2));
await browser.close();
