#!/usr/bin/env node
// SwingDanceSpot hybrid scraper — CLI runner.
// Usage:
//   node server/scraper/run.js [--limit N] [--venue <id>] [--url <url> ...] [--no-ai] [--max-ai N] [--output <path>]
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { scrapeVenuesHybrid } from "./hybridScraper.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const VENUES_PATH = path.resolve(HERE, "../data/texas-swing-venues.json");
const DEFAULT_OUTPUT = path.join(HERE, "last-run.json");

function parseArgs(argv) {
  const args = { urls: [], limit: null, venue: null, noAi: false, maxAi: 5, output: DEFAULT_OUTPUT };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    const next = () => argv[++i];
    if (a === "--limit") args.limit = Number(next());
    else if (a.startsWith("--limit=")) args.limit = Number(a.slice(8));
    else if (a === "--venue") args.venue = next();
    else if (a.startsWith("--venue=")) args.venue = a.slice(8);
    else if (a === "--url") args.urls.push(next());
    else if (a.startsWith("--url=")) args.urls.push(a.slice(6));
    else if (a === "--no-ai") args.noAi = true;
    else if (a === "--max-ai") args.maxAi = Number(next());
    else if (a.startsWith("--max-ai=")) args.maxAi = Number(a.slice(9));
    else if (a === "--output") args.output = path.resolve(next());
    else if (a.startsWith("--output=")) args.output = path.resolve(a.slice(9));
    else if (a === "--help" || a === "-h") args.help = true;
    else if (/^https?:\/\//i.test(a)) args.urls.push(a);
    else console.error("Unknown argument: " + a);
  }
  return args;
}

function loadVenues() {
  const data = JSON.parse(fs.readFileSync(VENUES_PATH, "utf8"));
  return Array.isArray(data) ? data : data.venues || [];
}

function summarize(r) {
  const ev = r.events.length;
  const rec = r.recurringSchedule.length;
  const ai = r.ai?.status ?? "-";
  return [r.parseQuality.padEnd(11), ("events=" + ev).padEnd(10), ("sched=" + rec).padEnd(9), ("ai=" + ai).padEnd(28), r.venueName || r.urls[0] || r.venueId].join(" ");
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    console.log("Usage: node server/scraper/run.js [--limit N] [--venue <id>] [--url <url>] [--no-ai] [--max-ai N] [--output <path>]");
    return;
  }
  let venues = [];
  if (args.urls.length) {
    venues = args.urls.map((u, i) => ({ id: "url-" + (i + 1), name: u, url: u }));
  } else {
    venues = loadVenues().map((v) => ({ id: v.id, name: v.name, website: v.website, calendarUrl: v.calendarUrl }));
    if (args.venue) {
      const q = args.venue.toLowerCase();
      venues = venues.filter((v) => v.id === args.venue || (v.name || "").toLowerCase().includes(q) || (v.id || "").includes(q));
      if (!venues.length) { console.error("No venue matched: " + args.venue); process.exitCode = 1; return; }
    }
    if (args.limit && args.limit > 0) venues = venues.slice(0, args.limit);
  }

  const started = Date.now();
  const { results, metrics, aiBudget } = await scrapeVenuesHybrid(venues, {
    allowAiFallback: !args.noAi,
    maxAiCalls: args.maxAi,
    onProgress: (r) => console.log(summarize(r)),
  });

  const output = {
    ranAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    options: { limit: args.limit, venue: args.venue, urls: args.urls, aiEnabled: !args.noAi, maxAiCalls: args.maxAi },
    metrics,
    aiBudget,
    results,
  };
  fs.mkdirSync(path.dirname(args.output), { recursive: true });
  fs.writeFileSync(args.output, JSON.stringify(output, null, 2));
  console.log("\nMetrics: " + JSON.stringify(metrics));
  console.log("AI budget: " + aiBudget.used + "/" + aiBudget.maxAiCalls + " calls used");
  console.log("Wrote " + args.output);
}

main().catch((err) => { console.error(err); process.exitCode = 1; });
