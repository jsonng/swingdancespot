// SwingDanceSpot hybrid scraper — unit tests (node server/scraper/test.js). No network needed.
import assert from "node:assert/strict";
import { parseHtml, stripHtmlToCompactText, detectBotWall } from "./htmlParser.js";
import { scrapeVenueHybrid, scrapeVenuesHybrid } from "./hybridScraper.js";
import { createAiBudget, detectProvider } from "./aiFallback.js";

let passed = 0, failed = 0;
async function test(name, fn) {
  try { await fn(); passed++; console.log("  PASS  " + name); }
  catch (err) { failed++; console.log("  FAIL  " + name + "\n        " + (err?.stack || err)); }
}

const JSONLD_COMPLETE = '<html><head><title>Swing Night</title><script type="application/ld+json">' +
  JSON.stringify({ "@context": "https://schema.org", "@graph": [
    { "@type": "WebSite", name: "x" },
    { "@type": "DanceEvent", name: "Thursday Swing Social", startDate: "2026-12-24T21:00:00-06:00", endDate: "2026-12-25T00:00:00-06:00", offers: { "@type": "Offer", price: "8" } },
  ] }) + '<\/script></head><body><h1>Swing Night</h1></body></html>';

const RECURRING_COMPLETE = '<html><body><h2>Weekly Dancing</h2><p>Thursdays 8:00 PM - 11:30 PM</p><p>Beginner lesson 8:15 PM</p><p>Cover $10</p></body></html>';

const EMPTY_HTML = '<html><body><div id="root"></div><p>Welcome to our dance studio. We love movement and community.</p></body></html>';
const PARTIAL_HTML = '<html><body><p>Join us on Thursdays for swing dancing with live music!</p></body></html>';
const BOTWALL = '<html><head><META NAME="robots" CONTENT="noindex,nofollow"><script src="/_Incapsula_Resource?SWJIYLWA=abc"><\/script><body></body></html>';

function countingMock() {
  const calls = [];
  const fn = async (args) => { calls.push(args); return { recurringSchedule: [{ days: ["Thursday"], startTime: "8:00 PM" }], upcomingEvents: [], coverCharge: null, liveMusic: true, confidence: 0.7, notes: "mock" }; };
  fn.calls = calls;
  return fn;
}

const NO_KEYS = {};

console.log("SwingDanceSpot hybrid scraper tests");

await test("JSON-LD complete HTML never invokes AI (aiCalls === 0)", async () => {
  assert.equal(parseHtml(JSONLD_COMPLETE).parseQuality, "complete");
  const mock = countingMock();
  const budget = createAiBudget(5);
  const r = await scrapeVenueHybrid({ id: "a", name: "A", url: "https://example.test/a" }, { html: JSONLD_COMPLETE, mockAiExtractor: mock, budget, env: NO_KEYS });
  assert.equal(mock.calls.length, 0);
  assert.equal(budget.used, 0);
  assert.equal(r.ai.attempted, false);
  assert.equal(r.events[0].title, "Thursday Swing Social");
  assert.equal(r.events[0].date, "2026-12-24");
  assert.equal(r.events[0].startTime, "9:00 PM");
  assert.equal(r.events[0].price, "$8");
});

await test("Recurring-schedule HTML (day + time) is complete and never invokes AI", async () => {
  const p = parseHtml(RECURRING_COMPLETE);
  assert.equal(p.parseQuality, "complete");
  assert.ok(p.recurringSchedule.some((s) => s.days.includes("Thursday") && s.startTime === "8:00 PM" && s.endTime === "11:30 PM"));
  const mock = countingMock();
  const r = await scrapeVenueHybrid({ id: "b", name: "B" }, { html: RECURRING_COMPLETE, mockAiExtractor: mock, budget: createAiBudget(5), env: NO_KEYS });
  assert.equal(mock.calls.length, 0);
  assert.equal(r.ai.attempted, false);
});

await test("Empty/unstructured HTML invokes AI fallback (mock extractor)", async () => {
  assert.equal(parseHtml(EMPTY_HTML).parseQuality, "empty");
  const mock = countingMock();
  const budget = createAiBudget(5);
  const r = await scrapeVenueHybrid({ id: "c", name: "C" }, { html: EMPTY_HTML, mockAiExtractor: mock, budget, env: NO_KEYS });
  assert.equal(mock.calls.length, 1);
  assert.equal(budget.used, 1);
  assert.equal(r.ai.status, "ai_success");
  assert.equal(r.source, "ai");
  assert.ok(mock.calls[0].text.length <= 5000);
});

await test("Partial HTML (day/music hints, no times) invokes AI fallback", async () => {
  assert.equal(parseHtml(PARTIAL_HTML).parseQuality, "partial");
  const mock = countingMock();
  const r = await scrapeVenueHybrid({ id: "d", name: "D" }, { html: PARTIAL_HTML, mockAiExtractor: mock, budget: createAiBudget(5), env: NO_KEYS });
  assert.equal(mock.calls.length, 1);
  assert.equal(r.ai.attempted, true);
});

await test("Empty HTML with no API key skips AI gracefully", async () => {
  assert.equal(detectProvider(NO_KEYS), null);
  const budget = createAiBudget(5);
  const r = await scrapeVenueHybrid({ id: "e", name: "E" }, { html: EMPTY_HTML, budget, env: NO_KEYS });
  assert.equal(r.ai.status, "skipped_no_api_key");
  assert.equal(r.ai.usedAi, false);
  assert.match(r.ai.reason, /XAI_API_KEY/);
  assert.equal(typeof r.ai.inputChars, "number");
  assert.equal(budget.used, 0);
});

await test("Provider detection order: XAI > OPENAI > ANTHROPIC", async () => {
  assert.equal(detectProvider({ OPENAI_API_KEY: "o", ANTHROPIC_API_KEY: "a" }).name, "openai");
  assert.equal(detectProvider({ XAI_API_KEY: "x", OPENAI_API_KEY: "o" }).model, "grok-3-mini");
  assert.equal(detectProvider({ ANTHROPIC_API_KEY: "a" }).name, "anthropic");
});

await test("maxAiCalls cap strictly stops AI calls once hit", async () => {
  const mock = countingMock();
  const venues = [1, 2, 3, 4].map((i) => ({ id: "v" + i, name: "V" + i }));
  // Each venue gets empty HTML via a fake fetch.
  const fetchImpl = async () => new Response(EMPTY_HTML, { status: 200, headers: { "content-type": "text/html" } });
  const withUrls = venues.map((v) => ({ ...v, url: "https://example.test/" + v.id }));
  const { results, metrics, aiBudget } = await scrapeVenuesHybrid(withUrls, { fetchImpl, mockAiExtractor: mock, maxAiCalls: 2, env: NO_KEYS });
  assert.equal(mock.calls.length, 2);
  assert.equal(aiBudget.used, 2);
  assert.equal(metrics.triggeredAiFallback, 2);
  assert.equal(metrics.aiBudgetCapped, 2);
  assert.deepEqual(results.map((r) => r.ai.status), ["ai_success", "ai_success", "skipped_budget_capped", "skipped_budget_capped"]);
});

await test("fetch_error (HTTP 404 / network / bot wall) never invokes AI", async () => {
  const mock = countingMock();
  const r404 = await scrapeVenueHybrid({ id: "f", url: "https://example.test/404" }, { fetchImpl: async () => new Response("nope", { status: 404 }), mockAiExtractor: mock, budget: createAiBudget(5) });
  assert.equal(r404.parseQuality, "fetch_error");
  const rNet = await scrapeVenueHybrid({ id: "g", url: "https://example.test/down" }, { fetchImpl: async () => { throw new TypeError("fetch failed"); }, mockAiExtractor: mock, budget: createAiBudget(5) });
  assert.equal(rNet.parseQuality, "fetch_error");
  assert.equal(detectBotWall(BOTWALL, 200), "incapsula");
  const rBot = await scrapeVenueHybrid({ id: "h", url: "https://example.test/wall" }, { fetchImpl: async () => new Response(BOTWALL, { status: 200 }), mockAiExtractor: mock, budget: createAiBudget(5) });
  assert.equal(rBot.parseQuality, "fetch_error");
  assert.equal(mock.calls.length, 0);
});

await test("--no-ai equivalent (allowAiFallback=false) never invokes AI on empty HTML", async () => {
  const mock = countingMock();
  const r = await scrapeVenueHybrid({ id: "i" }, { html: EMPTY_HTML, allowAiFallback: false, mockAiExtractor: mock });
  assert.equal(mock.calls.length, 0);
  assert.equal(r.ai.status, "skipped_ai_disabled");
});

await test("stripHtmlToCompactText removes scripts/styles/svg/nav/comments and caps length", async () => {
  const html = "<html><head><style>.a{}</style></head><body><!-- c --><nav>Menu Home</nav><script>var x=1;<\/script><svg><path/></svg><p>Hello&nbsp;&amp;   welcome</p><div>" + "word ".repeat(3000) + "</div></body></html>";
  const txt = stripHtmlToCompactText(html, 5000);
  assert.ok(!/var x|Menu Home|\.a\{\}|<|c -->/.test(txt));
  assert.ok(txt.startsWith("Hello & welcome"));
  assert.ok(txt.length <= 5000);
});

await test("WordPress Tribe + Squarespace markup and dated text listings parse as events", async () => {
  const tribe = '<article class="tribe-events-calendar-list__event"><div><time datetime="2026-12-22"><span>December 22 | 7:00 pm</span> - <span>10:00 pm</span></time></div><h3 class="tribe-events-calendar-list__event-title"><a href="/e/1">Hot Texas Swing Band</a></h3></article>';
  const p1 = parseHtml(tribe);
  assert.equal(p1.parseQuality, "complete");
  assert.ok(p1.events.some((e) => e.title === "Hot Texas Swing Band" && e.date === "2026-12-22" && e.startTime === "7:00 PM"));
  const sq = '<article class="eventlist-event"><h1 class="eventlist-title"><a href="/e/2" class="eventlist-title-link">Lindy Night</a></h1><time class="event-date" datetime="2026-12-26">Dec 26</time><time class="event-time-localized-start">8:00 PM</time></article>';
  const p2 = parseHtml(sq);
  assert.ok(p2.events.some((e) => e.title === "Lindy Night" && e.date === "2026-12-26"));
  const listing = "<html><body><p>DECEMBER 2026</p><p>Tues. Dec. 1st - WELDON HENSON 8p dancehall</p></body></html>";
  const p3 = parseHtml(listing);
  assert.ok(p3.events.some((e) => e.title === "WELDON HENSON" && e.date === "2026-12-01" && e.startTime === "8:00 PM"));
});

console.log("\n" + passed + " passed, " + failed + " failed");
process.exitCode = failed ? 1 : 0;
