// SwingDanceSpot hybrid scraper — primary plain-HTML parser (zero AI cost).
// ESM, Node >= 22, zero dependencies. Uses built-in fetch.

export const USER_AGENT = "SwingDanceSpot-Bot/1.0 (+https://swingdancespot.local; venue schedule checker)";
export const FETCH_TIMEOUT_MS = 12_000;
export const MAX_HTML_BYTES = 4_000_000;

const MONTHS = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};
const MONTH_RE = "(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)";
const DAY_FULL = {
  sunday: 0, monday: 1, tuesday: 2, wednesday: 3, thursday: 4, friday: 5, saturday: 6,
};
const DAY_ABBR = { sun: 0, mon: 1, tue: 2, tues: 2, wed: 3, thu: 4, thur: 4, thurs: 4, fri: 5, sat: 6 };
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
const DAY_WORD = "(sunday|monday|tuesday|wednesday|thursday|friday|saturday|sun|mon|tues|tue|wed|thurs|thur|thu|fri|sat)";
const TIME_RE = "(\\d{1,2})(?::(\\d{2}))?\\s*(a\\.?m\\.?|p\\.?m\\.?)|(\\d{1,2})(?::(\\d{2}))\\s*(a|p)?\\b|(\\d{1,2})\\s*(a|p)\\b";

// ---------------------------------------------------------------- text utils

const NAMED_ENTITIES = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘",
  rdquo: "”", ldquo: "“", hellip: "…", copy: "©", reg: "®", trade: "™", middot: "·", bull: "•", eacute: "é",
};

export function decodeEntities(s) {
  if (!s) return "";
  return String(s)
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => safeCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => safeCodePoint(parseInt(d, 10)))
    .replace(/&([a-z]+);/gi, (m, n) => (n.toLowerCase() in NAMED_ENTITIES ? NAMED_ENTITIES[n.toLowerCase()] : m));
}

function safeCodePoint(n) {
  try { return String.fromCodePoint(n); } catch { return ""; }
}

function cleanText(s) {
  return decodeEntities(String(s ?? "").replace(/<[^>]+>/g, " ")).replace(/[\u200b\u200c\u200d\ufeff]/g, "").replace(/\s+/g, " ").trim();
}

/**
 * Removes scripts, styles, svg, nav, comments and collapses whitespace.
 * (Footers are kept: many Wix/Squarespace venue sites put hours and schedules there.)
 * Block-level tags become newlines so schedule lines stay separated.
 */
export function stripHtmlToCompactText(html, maxChars = 5000) {
  if (!html) return "";
  let s = String(html);
  s = s.replace(/<!--[\s\S]*?-->/g, " ");
  s = s.replace(/<(script|style|svg|noscript|template|nav)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");
  s = s.replace(/<\/?(br|p|div|li|tr|h[1-6]|article|section|header|time|td|th|dt|dd|blockquote|figcaption)\b[^>]*>/gi, "\n");
  s = s.replace(/<[^>]+>/g, " ");
  s = decodeEntities(s).replace(/[\u200b\u200c\u200d\ufeff]/g, "");
  s = s
    .split("\n")
    .map((line) => line.replace(/[ \t\r\f\v\u00a0]+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  if (maxChars > 0 && s.length > maxChars) s = s.slice(0, maxChars);
  return s;
}

function dayIndex(word) {
  if (!word) return null;
  const w = word.toLowerCase().replace(/\.$/, "");
  if (w in DAY_FULL) return DAY_FULL[w];
  if (w in DAY_ABBR) return DAY_ABBR[w];
  return null;
}

function monthIndex(word) {
  if (!word) return null;
  const w = word.toLowerCase().replace(/\.$/, "");
  return MONTHS[w] ?? MONTHS[w.slice(0, 3)] ?? null;
}

function pad(n) { return String(n).padStart(2, "0"); }

/** Parses a time token into "h:mm AM/PM" or null. */
export function normalizeTime(token) {
  if (!token) return null;
  const m = String(token).trim().toLowerCase().match(/^(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?|a|p)?$/);
  if (!m) return null;
  let h = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  const ap = m[3] ? m[3][0] : null;
  if (h > 23 || min > 59) return null;
  if (ap === "p" && h < 12) h += 12;
  if (ap === "a" && h === 12) h = 0;
  if (!ap && !m[2]) return null;
  const suffix = h >= 12 ? "PM" : "AM";
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return h12 + ":" + pad(min) + " " + suffix;
}

const RANGE_RE = /\b(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?)?\s*(?:-|–|—|to)\s*(\d{1,2})(?::(\d{2}))?\s*(a\.?m\.?|p\.?m\.?|[ap]\b)/gi;

function findTimes(text) {
  const out = [];
  const consumed = [];
  let rm;
  RANGE_RE.lastIndex = 0;
  while ((rm = RANGE_RE.exec(text))) {
    const endAp = rm[6][0].toLowerCase();
    let startAp = rm[3] ? rm[3][0].toLowerCase() : null;
    if (!startAp) {
      const sh = Number(rm[1]);
      // "8-9PM" -> both PM; "11-2PM" -> 11 AM to 2 PM
      startAp = endAp === "p" && sh !== 12 && sh > Number(rm[4]) && sh <= 12 && Number(rm[4]) !== 12 ? "a" : endAp;
      if (endAp === "a") startAp = "a";
    }
    const a = normalizeTime(rm[1] + (rm[2] ? ":" + rm[2] : "") + " " + startAp);
    const b = normalizeTime(rm[4] + (rm[5] ? ":" + rm[5] : "") + " " + endAp);
    if (a && b) {
      out.push({ time: a, index: rm.index, raw: rm[0] });
      out.push({ time: b, index: rm.index + rm[0].length - rm[0].split(/-|–|—|to/).pop().length, raw: "" });
      consumed.push([rm.index, rm.index + rm[0].length]);
    }
  }
  const re = new RegExp(TIME_RE, "gi");
  let m;
  while ((m = re.exec(text))) {
    let norm = null;
    if (m[1] !== undefined) norm = normalizeTime(m[1] + (m[2] ? ":" + m[2] : "") + " " + m[3]);
    else if (m[4] !== undefined) norm = normalizeTime(m[4] + ":" + m[5] + (m[6] ? " " + m[6] : ""));
    else if (m[7] !== undefined) norm = normalizeTime(m[7] + " " + m[8]);
    if (norm && !consumed.some(([a, b]) => m.index >= a && m.index < b)) out.push({ time: norm, index: m.index, raw: m[0] });
  }
  return out.sort((x, y) => x.index - y.index);
}

function isoDateParts(value) {
  if (!value) return null;
  const s = String(value).trim();
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
  if (m) {
    return { date: m[1] + "-" + m[2] + "-" + m[3], time: m[4] ? normalizeTime(m[4] + ":" + m[5]) : null };
  }
  return null;
}

function centralToday() {
  const parts = new Intl.DateTimeFormat("en-US", { timeZone: "America/Chicago", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
  const get = (t) => parts.find((p) => p.type === t)?.value;
  return { year: Number(get("year")), month: Number(get("month")), day: Number(get("day")) };
}

// ---------------------------------------------------------------- fetching

/**
 * Fetches a URL with timeout, polite UA and redirects followed.
 * Returns { ok, status, finalUrl, html, error, blocked }
 */
export async function fetchPage(url, { timeoutMs = FETCH_TIMEOUT_MS, fetchImpl = fetch } = {}) {
  if (!url || !/^https?:\/\//i.test(url)) return { ok: false, url, status: null, error: "invalid_url", html: "" };
  try {
    const res = await fetchImpl(url, {
      redirect: "follow",
      signal: AbortSignal.timeout(timeoutMs),
      headers: {
        "user-agent": USER_AGENT,
        accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        "accept-language": "en-US,en;q=0.9",
      },
    });
    const status = res.status;
    let html = "";
    try {
      const buf = await res.arrayBuffer();
      html = new TextDecoder("utf-8").decode(buf.byteLength > MAX_HTML_BYTES ? buf.slice(0, MAX_HTML_BYTES) : buf);
    } catch { html = ""; }
    const blocked = detectBotWall(html, status);
    if (!res.ok) return { ok: false, url, status, finalUrl: res.url || url, html, error: "http_" + status, blocked };
    if (blocked) return { ok: false, url, status, finalUrl: res.url || url, html, error: "bot_challenge (" + blocked + ")", blocked };
    return { ok: true, url, status, finalUrl: res.url || url, html, error: null, blocked: null };
  } catch (err) {
    const name = err?.name || "";
    const error = name === "TimeoutError" || name === "AbortError" ? "timeout_" + timeoutMs + "ms" : "network_error: " + (err?.cause?.code || err?.message || String(err));
    return { ok: false, url, status: null, error, html: "" };
  }
}

/** Detects anti-bot interstitials that return HTTP 200 with no real content. */
export function detectBotWall(html, status) {
  const h = String(html || "");
  if (/_Incapsula_Resource|incap_ses|Incapsula incident/i.test(h) && h.length < 20_000) return "incapsula";
  if (/cf-browser-verification|challenge-platform|cf_chl_|Just a moment\.\.\./i.test(h) && h.length < 60_000) return "cloudflare";
  if (/<title>\s*(Access Denied|Attention Required|Robot Check)/i.test(h)) return "access_denied";
  if (/px-captcha|perimeterx/i.test(h) && h.length < 30_000) return "perimeterx";
  if (status === 403 && h.length < 5_000) return "forbidden";
  return null;
}

// ---------------------------------------------------------------- strategy a: JSON-LD

function extractJsonLdBlocks(html) {
  const blocks = [];
  const re = /<script\b[^>]*type\s*=\s*["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let m;
  while ((m = re.exec(html))) {
    const raw = m[1].trim().replace(/^<!\[CDATA\[/, "").replace(/\]\]>$/, "");
    if (!raw) continue;
    try { blocks.push(JSON.parse(raw)); } catch {
      try { blocks.push(JSON.parse(decodeEntities(raw))); } catch { /* ignore malformed JSON-LD */ }
    }
  }
  return blocks;
}

function flattenJsonLd(node, out = []) {
  if (!node) return out;
  if (Array.isArray(node)) { for (const n of node) flattenJsonLd(n, out); return out; }
  if (typeof node !== "object") return out;
  out.push(node);
  if (node["@graph"]) flattenJsonLd(node["@graph"], out);
  if (node.itemListElement) flattenJsonLd(node.itemListElement, out);
  if (node.item && typeof node.item === "object") flattenJsonLd(node.item, out);
  if (node.subEvent) flattenJsonLd(node.subEvent, out);
  if (node.events) flattenJsonLd(node.events, out);
  if (node.event) flattenJsonLd(node.event, out);
  return out;
}

function typesOf(node) {
  const t = node?.["@type"];
  return (Array.isArray(t) ? t : [t]).filter(Boolean).map(String);
}

function isEventType(types) {
  return types.some((t) => /Event$/i.test(t));
}

function offerPrice(offers) {
  const list = Array.isArray(offers) ? offers : offers ? [offers] : [];
  for (const o of list) {
    if (!o || typeof o !== "object") continue;
    const p = o.price ?? o.lowPrice;
    if (p !== undefined && p !== null && p !== "") {
      const n = Number(p);
      if (!Number.isNaN(n)) return n === 0 ? "Free" : "$" + (Number.isInteger(n) ? String(n) : n.toFixed(2));
      return String(p);
    }
  }
  return null;
}

function locationName(loc) {
  if (!loc) return null;
  if (typeof loc === "string") return loc;
  const l = Array.isArray(loc) ? loc[0] : loc;
  if (!l || typeof l !== "object") return null;
  const addr = l.address;
  const addrStr = typeof addr === "string" ? addr : addr && typeof addr === "object" ? [addr.streetAddress, addr.addressLocality].filter(Boolean).join(", ") : "";
  return [l.name, addrStr].filter(Boolean).join(" — ") || null;
}

function performerName(p) {
  if (!p) return null;
  const list = Array.isArray(p) ? p : [p];
  const names = list.map((x) => (typeof x === "string" ? x : x?.name)).filter((n) => n && !/^(Organization|Person|MusicGroup|PerformingGroup|Thing)$/i.test(String(n).trim()));
  return names.length ? names.join(", ") : null;
}

export function parseJsonLd(html) {
  const events = [];
  const recurringSchedule = [];
  const nodes = flattenJsonLd(extractJsonLdBlocks(html));
  for (const node of nodes) {
    const types = typesOf(node);
    if (isEventType(types)) {
      const start = isoDateParts(node.startDate);
      const end = isoDateParts(node.endDate);
      const title = cleanText(node.name);
      if (!title && !start) continue;
      events.push({
        title: title || null,
        date: start?.date ?? null,
        startTime: start?.time ?? null,
        endTime: end?.time ?? null,
        endDate: end?.date ?? null,
        price: offerPrice(node.offers),
        performer: performerName(node.performer),
        location: locationName(node.location),
        url: typeof node.url === "string" ? node.url : null,
        source: "json-ld",
      });
    }
    const specs = node.openingHoursSpecification ? (Array.isArray(node.openingHoursSpecification) ? node.openingHoursSpecification : [node.openingHoursSpecification]) : [];
    for (const spec of specs) {
      if (!spec || typeof spec !== "object") continue;
      const days = (Array.isArray(spec.dayOfWeek) ? spec.dayOfWeek : [spec.dayOfWeek]).filter(Boolean)
        .map((d) => dayIndex(String(d).replace(/^https?:\/\/schema\.org\//i, ""))).filter((d) => d !== null);
      const opens = spec.opens ? normalizeTime(to24(spec.opens)) : null;
      const closes = spec.closes ? normalizeTime(to24(spec.closes)) : null;
      if (days.length) recurringSchedule.push({ days: days.map((d) => DAY_NAMES[d]), daysOfWeek: days, startTime: opens, endTime: closes, label: "opening hours", kind: "hours", source: "json-ld" });
    }
    const oh = node.openingHours ? (Array.isArray(node.openingHours) ? node.openingHours : [node.openingHours]) : [];
    for (const entry of oh) {
      const parsed = parseOpeningHoursString(String(entry));
      if (parsed) recurringSchedule.push({ ...parsed, label: "opening hours", kind: "hours", source: "json-ld" });
    }
  }
  return { events, recurringSchedule };
}

function to24(t) {
  const m = String(t).match(/^(\d{1,2}):(\d{2})/);
  return m ? m[1] + ":" + m[2] : String(t);
}

function parseOpeningHoursString(s) {
  const m = s.match(/^\s*([A-Za-z]{2})(?:\s*-\s*([A-Za-z]{2}))?\s+(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/);
  if (!m) return null;
  const a = dayIndex(m[1]);
  const b = m[2] ? dayIndex(m[2]) : a;
  if (a === null || b === null) return null;
  const days = expandDayRange(a, b);
  return { days: days.map((d) => DAY_NAMES[d]), daysOfWeek: days, startTime: normalizeTime(m[3]), endTime: normalizeTime(m[4]) };
}

function expandDayRange(a, b) {
  const out = [];
  let d = a;
  for (let i = 0; i < 7; i++) { out.push(d); if (d === b) break; d = (d + 1) % 7; }
  return out;
}

// ---------------------------------------------------------------- strategy b: calendar markup

function attr(tag, name) {
  const m = tag.match(new RegExp("\\b" + name + "\\s*=\\s*(\"([^\"]*)\"|'([^']*)'|([^\\s>]+))", "i"));
  return m ? decodeEntities(m[2] ?? m[3] ?? m[4] ?? "") : null;
}

function priceFromText(text) {
  if (!text) return null;
  if (/\bfree\b/i.test(text)) return "Free";
  const m = text.match(/\$\s?\d+(?:\.\d{2})?/);
  return m ? m[0].replace(/\s/g, "") : null;
}

/** WordPress "The Events Calendar": list view articles and month-view mobile event articles. */
export function parseTribeEvents(html) {
  const events = [];
  const re = /<article\b([^>]*)>([\s\S]*?)<\/article>/gi;
  let m;
  while ((m = re.exec(html))) {
    const cls = attr(m[1], "class") || "";
    if (!/tribe/i.test(cls) || !/event/i.test(cls)) continue;
    if (/tooltip/i.test(cls)) continue;
    const inner = m[2];
    const titleM = inner.match(/<(h[1-4]|a)\b[^>]*class="[^"]*tribe-events[^"]*title[^"]*"[^>]*>([\s\S]*?)<\/\1>/i)
      || inner.match(/<h[1-4]\b[^>]*>([\s\S]*?)<\/h[1-4]>/i);
    let title = null, url = null;
    if (titleM) {
      const chunk = titleM[2] ?? titleM[1];
      title = cleanText(chunk);
      const a = chunk.match(/<a\b([^>]*)>/i);
      if (a) url = attr(a[1], "href");
    }
    if (!url) { const a = inner.match(/<a\b([^>]*href[^>]*)>/i); if (a) url = attr(a[1], "href"); }
    const times = [...inner.matchAll(/<time\b([^>]*)>([\s\S]*?)<\/time>/gi)];
    let date = null, startTime = null, endTime = null;
    for (const t of times) {
      const dt = attr(t[1], "datetime");
      const iso = isoDateParts(dt);
      if (iso && !date) {
        date = iso.date;
        const found = findTimes(cleanText(t[2]));
        startTime = iso.time ?? found[0]?.time ?? null;
        if (found[1]) endTime = found[1].time;
      }
    }
    const costM = inner.match(/class="[^"]*(?:cost|price)[^"]*"[^>]*>([\s\S]*?)<\/(?:div|span)>/i);
    const price = costM ? priceFromText(cleanText(costM[1])) : (/free-event/.test(cls) ? "Free" : null);
    if (!title && !date) continue;
    events.push({ title, date, startTime, endTime, price, url, source: "tribe-events" });
  }
  return dedupeEvents(events);
}

/** Squarespace event lists. */
export function parseSquarespaceEvents(html) {
  const events = [];
  const re = /<article\b([^>]*class="[^"]*eventlist-event[^"]*"[^>]*)>([\s\S]*?)<\/article>/gi;
  let m;
  while ((m = re.exec(html))) {
    const inner = m[2];
    const titleM = inner.match(/class="[^"]*eventlist-title[^"]*"[^>]*>([\s\S]*?)<\/(?:a|h\d)>/i)
      || inner.match(/class="[^"]*eventlist-event--link[^"]*"[^>]*>([\s\S]*?)<\/a>/i);
    const title = titleM ? cleanText(titleM[1]) : null;
    const link = inner.match(/<a\b([^>]*class="[^"]*eventlist-title-link[^"]*"[^>]*)>/i) || inner.match(/<a\b([^>]*href[^>]*)>/i);
    const url = link ? attr(link[1], "href") : null;
    const t = inner.match(/<time\b([^>]*class="[^"]*event-date[^"]*"[^>]*)>/i) || inner.match(/<time\b([^>]*)>/i);
    const iso = t ? isoDateParts(attr(t[1], "datetime")) : null;
    const st = inner.match(/class="[^"]*event-time-localized-start[^"]*"[^>]*>([\s\S]*?)<\/time>/i);
    const et = inner.match(/class="[^"]*event-time-localized-end[^"]*"[^>]*>([\s\S]*?)<\/time>/i);
    if (!title && !iso) continue;
    events.push({
      title, date: iso?.date ?? null,
      startTime: st ? normalizeTime(cleanText(st[1]).toLowerCase()) : null,
      endTime: et ? normalizeTime(cleanText(et[1]).toLowerCase()) : null,
      price: priceFromText(cleanText(inner)), url, source: "squarespace",
    });
  }
  return dedupeEvents(events);
}

/**
 * Generic semantic markup: <time datetime> inside <article>/<li> cards, and
 * microdata (itemprop=startDate). Uses nearby heading/link text as the title.
 */
export function parseSemanticTimeMarkup(html) {
  const events = [];
  const body = html.replace(/<!--[\s\S]*?-->/g, " ").replace(/<(script|style|svg|noscript)\b[^>]*>[\s\S]*?<\/\1>/gi, " ");
  const containerRe = /<(article|li)\b([^>]*)>([\s\S]*?)<\/\1>/gi;
  let m;
  while ((m = containerRe.exec(body))) {
    const inner = m[3];
    if (inner.length > 20_000) continue;
    const ev = eventFromContainer(inner, "semantic");
    if (ev) events.push(ev);
  }
  const microRe = /<[^>]+itemtype\s*=\s*["']https?:\/\/schema\.org\/(?:\w*Event)["'][^>]*>([\s\S]{0,6000}?)<\/(?:article|div|li|section)>/gi;
  while ((m = microRe.exec(body))) {
    const inner = m[1];
    const startTag = inner.match(/<[^>]+itemprop\s*=\s*["']startDate["'][^>]*>/i);
    const startVal = startTag ? attr(startTag[0], "datetime") || attr(startTag[0], "content") : null;
    const iso = isoDateParts(startVal);
    const nameM = inner.match(/<[^>]+itemprop\s*=\s*["']name["'][^>]*>([\s\S]*?)<\/[^>]+>/i);
    const title = nameM ? cleanText(nameM[1]) : null;
    if (iso || title) events.push({ title, date: iso?.date ?? null, startTime: iso?.time ?? null, endTime: null, price: null, url: null, source: "microdata" });
  }
  return dedupeEvents(events);
}

function eventFromContainer(inner, source) {
  const t = inner.match(/<time\b([^>]*)>([\s\S]*?)<\/time>/i);
  const sd = inner.match(/<[^>]+itemprop\s*=\s*["']startDate["'][^>]*>/i);
  let iso = t ? isoDateParts(attr(t[1], "datetime")) : null;
  if (!iso && sd) iso = isoDateParts(attr(sd[0], "datetime") || attr(sd[0], "content"));
  if (!iso && t) {
    const d = parseLooseDate(cleanText(t[2]));
    if (d) iso = { date: d, time: null };
  }
  if (!iso) return null;
  const head = inner.match(/<h[1-6]\b[^>]*>([\s\S]*?)<\/h[1-6]>/i);
  let title = head ? cleanText(head[1]) : null;
  if (!title) {
    const a = inner.match(/<a\b[^>]*>([\s\S]*?)<\/a>/i);
    title = a ? cleanText(a[1]) : null;
  }
  if (!title || title.length < 2 || title.length > 160) return null;
  const link = inner.match(/<a\b([^>]*href[^>]*)>/i);
  const times = findTimes(cleanText(inner));
  return {
    title, date: iso.date, startTime: iso.time ?? times[0]?.time ?? null, endTime: times[1]?.time ?? null,
    price: priceFromText(cleanText(inner)), url: link ? attr(link[1], "href") : null, source,
  };
}

/** Parses "December 1", "Dec. 1st, 2026", "12/1/2026" into YYYY-MM-DD (infers year when missing). */
export function parseLooseDate(text, ctx = {}) {
  if (!text) return null;
  const today = ctx.today ?? centralToday();
  let m = text.match(new RegExp("\\b" + MONTH_RE + "\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?:,?\\s*(\\d{4}))?", "i"));
  if (m) {
    const month = monthIndex(m[1]);
    const day = Number(m[2]);
    let year = m[3] ? Number(m[3]) : ctx.year ?? today.year;
    if (!m[3] && !ctx.year && month < today.month - 6) year += 1;
    if (!month || day < 1 || day > 31) return null;
    return year + "-" + pad(month) + "-" + pad(day);
  }
  m = text.match(/\b(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\b/);
  if (m) {
    const month = Number(m[1]), day = Number(m[2]);
    let year = m[3] ? Number(m[3]) : today.year;
    if (year < 100) year += 2000;
    if (month < 1 || month > 12 || day < 1 || day > 31) return null;
    return year + "-" + pad(month) + "-" + pad(day);
  }
  return null;
}

/** HTML tables whose rows pair a date/day with a description. */
export function parseTables(html) {
  const events = [];
  const recurringSchedule = [];
  const tables = html.match(/<table\b[\s\S]*?<\/table>/gi) || [];
  for (const table of tables) {
    const rows = table.match(/<tr\b[\s\S]*?<\/tr>/gi) || [];
    for (const row of rows) {
      const cells = (row.match(/<t[dh]\b[^>]*>[\s\S]*?<\/t[dh]>/gi) || []).map(cleanText);
      if (cells.length < 2) continue;
      const joined = cells.join(" | ");
      const date = parseLooseDate(cells[0]) || (/^\d{4}-\d{2}-\d{2}/.test(cells[0]) ? cells[0].slice(0, 10) : null);
      const times = findTimes(joined);
      if (date && cells[1]) {
        events.push({ title: cells[1].slice(0, 160), date, startTime: times[0]?.time ?? null, endTime: times[1]?.time ?? null, price: priceFromText(joined), url: null, source: "table" });
        continue;
      }
      const days = daysInText(cells[0]);
      if (days.length && times.length) {
        recurringSchedule.push({ days: days.map((d) => DAY_NAMES[d]), daysOfWeek: days, startTime: times[0].time, endTime: times[1]?.time ?? null, label: cells.slice(1).join(" — ").slice(0, 160), kind: "schedule", source: "table" });
      }
    }
  }
  return { events: dedupeEvents(events), recurringSchedule };
}

function daysInText(text) {
  const days = new Set();
  const s = String(text || "");
  const rangeRe = new RegExp("\\b" + DAY_WORD + "s?\\b\\.?\\s*(?:-|–|—|to|through|thru)\\s*\\b" + DAY_WORD + "s?\\b", "gi");
  let m;
  while ((m = rangeRe.exec(s))) {
    const a = dayIndex(m[1]), b = dayIndex(m[2]);
    if (a !== null && b !== null) for (const d of expandDayRange(a, b)) days.add(d);
  }
  const re = new RegExp("\\b" + DAY_WORD + "s?\\b\\.?", "gi");
  while ((m = re.exec(s))) {
    const d = dayIndex(m[1]);
    if (d !== null) days.add(d);
  }
  return [...days].sort((a, b) => a - b);
}

// ---------------------------------------------------------------- strategy c: text heuristics

const MUSIC_KEYWORDS = /\b(live (?:band|music|bands)|band|bands|orchestra|big band|dj(?:'d|ed)?|swing|lindy|honky[- ]?tonk|two[- ]step|dance lesson|lessons?|social dance|western swing)\b/i;

export function parseTextHeuristics(text, options = {}) {
  const lines = String(text || "").split("\n").map((l) => l.trim()).filter(Boolean);
  const events = [];
  const recurringSchedule = [];
  let ctxYear = null;
  const ctx = { ...options };
  let headingDays = null;
  let headingAge = 99;
  const today = centralToday();

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const mh = line.match(new RegExp("^" + MONTH_RE + "\\.?,?\\s+(\\d{4})$", "i"));
    if (mh) { ctxYear = Number(mh[2]); headingDays = null; continue; }

    const dated = matchDatedLine(line, { year: ctxYear, today, pageTitle: ctx.pageTitle });
    if (dated) { events.push(dated); headingAge++; continue; }

    const times = findTimes(line);
    const days = daysInText(line);
    const isDayHeading = days.length > 0 && times.length === 0 && line.length <= 40 && !/\d{1,2}(st|nd|rd|th)\b/.test(line);
    if (isDayHeading) { headingDays = days; headingAge = 0; continue; }

    if (days.length && times.length) {
      const kind = /\b(open|hours|visit)\b/i.test(line) || (i > 0 && /^(visit|hours|open)\b/i.test(lines[i - 1])) ? "hours" : /\blessons?\b/i.test(line) ? "lesson" : "schedule";
      recurringSchedule.push({
        days: days.map((d) => DAY_NAMES[d]), daysOfWeek: days,
        startTime: times[0].time, endTime: times[1]?.time ?? null,
        label: line.slice(0, 160), kind, source: "text",
      });
      headingAge++;
      continue;
    }

    if (headingDays && times.length && headingAge <= 12) {
      const kind = /\b(lessons?|class|intro|workshop|sampler)\b/i.test(line) ? "lesson" : "schedule";
      recurringSchedule.push({
        days: headingDays.map((d) => DAY_NAMES[d]), daysOfWeek: headingDays,
        startTime: times[0].time, endTime: times[1]?.time ?? null,
        label: line.slice(0, 160), kind, source: "text-heading",
      });
    }
    if (headingDays) headingAge++;
  }
  return { events: dedupeEvents(events), recurringSchedule: dedupeSchedule(recurringSchedule) };
}

function matchDatedLine(line, ctx) {
  const head = line.slice(0, 40);
  const dateRe = new RegExp("^(?:" + DAY_WORD + "[a-z]*\\.?,?\\s+)?(?:" + MONTH_RE + "\\.?\\s+\\d{1,2}(?:st|nd|rd|th)?\\b|\\d{1,2}\\/\\d{1,2}(?:\\/\\d{2,4})?\\b)", "i");
  if (!dateRe.test(head)) return null;
  const date = parseLooseDate(head, ctx);
  if (!date) return null;
  const rest = line.replace(dateRe, "").replace(/^,?\s*(?:\d{4})?\s*[,|:\-–—]*\s*/, "");
  if (/^closed\b/i.test(rest)) return null;
  const times = findTimes(line);
  let title = rest;
  if (times.length) {
    const last = times[Math.min(times.length, 2) - 1];
    const after = line.slice(last.index + last.raw.length).replace(/^[\s\-–—|,:]+/, "").trim();
    const idx = rest.toLowerCase().indexOf(times[0].raw.trim().toLowerCase());
    const before = idx >= 0 ? rest.slice(0, idx).replace(/[\s\-–—|,:]+$/, "").trim() : "";
    title = before.length >= 3 ? before : after.length >= 3 ? after : rest;
  }
  title = title.replace(/[\s\-–—|,]+$/, "").trim();
  if (!title || title.length < 2) return null;
  if (/^(events?|calendar|schedule)$/i.test(title)) return null;
  if (/^(view all|see other|load more|more dates|show more)\b/i.test(title)) return null;
  // "Other dates" lists like "Thu, Dec 31, 7:00 PM" leave only a time: borrow the page's event title.
  if (/^[\d\s:apmAPM.–—-]+$/.test(title)) {
    const h1 = ctx.pageTitle;
    if (!h1) return null;
    title = h1;
  }
  return {
    title: title.slice(0, 160), date,
    startTime: times[0]?.time ?? null, endTime: times.length > 1 ? times[1].time : null,
    price: priceFromText(line), url: null, source: "text-listing",
  };
}

function extractCoverCharge(text) {
  const s = String(text || "");
  const lines = s.split("\n");
  const hits = [];
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const money = /\$\s?\d/.test(line) || /\b(free|no cover)\b/i.test(line);
    if (/\b(cover|admission|cost|entry|door charge)\b/i.test(line) && money) hits.push(line.slice(0, 160));
    else if (/^(admission|admission cost|cover|cover charge|cost)\b[:\s]*$/i.test(line)) {
      for (const nxt of lines.slice(i + 1, i + 4)) if (/\$\s?\d|\bfree\b/i.test(nxt)) hits.push(nxt.slice(0, 160));
    }
  }
  if (!hits.length) {
    const m = s.match(/\b(?:\$\s?\d+(?:\.\d{2})?\s*(?:cover|at the door|admission)|(?:cover|admission)\s*(?:charge)?\s*[:\-]?\s*\$\s?\d+(?:\.\d{2})?|no cover|free admission)\b/i);
    if (m) hits.push(m[0]);
  }
  return hits.length ? [...new Set(hits)].slice(0, 4) : null;
}

function extractLessonTimes(text, recurring) {
  const out = [];
  for (const r of recurring) if (r.kind === "lesson" || /\b(lesson|class|intro|workshop|sampler)\b/i.test(r.label || "")) out.push((r.days.join("/") + " " + (r.startTime ?? "") + (r.endTime ? "–" + r.endTime : "") + " — " + (r.label ?? "")).trim());
  for (const line of String(text || "").split("\n")) {
    if (/\b(lessons?|class|workshop|intro)\b/i.test(line) && findTimes(line).length && !out.some((o) => o.includes(line.slice(0, 40)))) out.push(line.slice(0, 160));
  }
  return [...new Set(out)].slice(0, 8);
}

function extractLiveMusic(text) {
  const hits = [];
  for (const line of String(text || "").split("\n")) {
    if (/\b(live (?:band|music|bands)|live swing|big band|orchestra|band nights?|with (?:a |the )?live)\b/i.test(line)) hits.push(line.slice(0, 160));
  }
  return { mentioned: hits.length > 0, mentions: [...new Set(hits)].slice(0, 6) };
}

// ---------------------------------------------------------------- dedupe

function dedupeEvents(events) {
  const seen = new Map();
  for (const e of events) {
    const key = (e.title || "").toLowerCase().replace(/\s+/g, " ").trim() + "|" + (e.date || "");
    const prev = seen.get(key);
    if (!prev) seen.set(key, e);
    else {
      for (const k of ["startTime", "endTime", "price", "url", "performer", "location"]) if (!prev[k] && e[k]) prev[k] = e[k];
    }
  }
  // Drop title-only duplicates of dated events are fine; drop events with neither title nor date.
  return [...seen.values()].filter((e) => e.title || e.date);
}

function dedupeSchedule(list) {
  const seen = new Map();
  for (const r of list) {
    const key = (r.daysOfWeek || []).join(",") + "|" + (r.startTime || "") + "|" + (r.endTime || "") + "|" + (r.label || "").toLowerCase();
    if (!seen.has(key)) seen.set(key, r);
  }
  return [...seen.values()];
}

// ---------------------------------------------------------------- quality + orchestration

export function computeParseQuality({ events, recurringSchedule, hints }) {
  const structuredEvent = events.some((e) => e.date && e.title);
  const clearRecurring = recurringSchedule.some((r) => (r.daysOfWeek?.length || r.days?.length) && r.startTime);
  if (structuredEvent || clearRecurring) return "complete";
  if (hints.dayMention || hints.musicMention || hints.timeMention || hints.dateMention || events.length || recurringSchedule.length) return "partial";
  return "empty";
}

/** Parses already-fetched HTML (no network). */
export function parseHtml(html, { sourceUrl = null } = {}) {
  const h = String(html || "");
  const strategies = [];
  const jsonLd = parseJsonLd(h);
  if (jsonLd.events.length || jsonLd.recurringSchedule.length) strategies.push("json-ld");
  const tribe = parseTribeEvents(h);
  if (tribe.length) strategies.push("tribe-events");
  const sqs = parseSquarespaceEvents(h);
  if (sqs.length) strategies.push("squarespace");
  const semantic = parseSemanticTimeMarkup(h);
  if (semantic.length) strategies.push("semantic-time");
  const tables = parseTables(h);
  if (tables.events.length || tables.recurringSchedule.length) strategies.push("tables");
  const text = stripHtmlToCompactText(h, 200_000);
  const titleM = h.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i) || h.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i);
  const pageTitle = titleM ? cleanText(titleM[1]).split(/\s+[|\u2013-]\s+/)[0].trim() || null : null;
  const heuristics = parseTextHeuristics(text, { pageTitle });
  if (heuristics.events.length || heuristics.recurringSchedule.length) strategies.push("text-heuristics");

  const events = dedupeEvents([...jsonLd.events, ...tribe, ...sqs, ...semantic, ...tables.events, ...heuristics.events])
    .map((e) => ({ ...e, pageUrl: sourceUrl }));
  const recurringSchedule = dedupeSchedule([...jsonLd.recurringSchedule, ...tables.recurringSchedule, ...heuristics.recurringSchedule]);

  const hints = {
    dayMention: new RegExp("\\b" + DAY_WORD + "s?\\b", "i").test(text),
    timeMention: findTimes(text).length > 0,
    dateMention: new RegExp("\\b" + MONTH_RE + "\\.?\\s+\\d{1,2}\\b", "i").test(text),
    musicMention: MUSIC_KEYWORDS.test(text),
  };
  const parseQuality = computeParseQuality({ events, recurringSchedule, hints });
  return {
    parseQuality,
    strategies,
    events,
    recurringSchedule,
    coverCharge: extractCoverCharge(text),
    lessonTimes: extractLessonTimes(text, recurringSchedule),
    liveMusic: extractLiveMusic(text),
    hints,
    textChars: text.length,
    compactText: stripHtmlToCompactText(h, 5000),
  };
}

/**
 * Fetches a venue's website (and optional calendar URL) and parses them.
 * venue: { id, name, website | url, calendarUrl | eventsUrl }
 */
export async function scrapeVenueHtml(venue, options = {}) {
  const primary = venue.url || venue.website || null;
  const secondary = venue.eventsUrl || venue.calendarUrl || null;
  const urls = [...new Set([primary, secondary].filter(Boolean))];
  const fetches = [];
  const parsedPages = [];
  for (const url of urls) {
    const f = await fetchPage(url, options);
    fetches.push({ url, finalUrl: f.finalUrl ?? null, status: f.status ?? null, ok: f.ok, error: f.error ?? null, bytes: f.html?.length ?? 0 });
    if (f.ok) parsedPages.push({ url: f.finalUrl || url, parsed: parseHtml(f.html, { sourceUrl: f.finalUrl || url }) });
  }

  const base = { venueId: venue.id ?? null, venueName: venue.name ?? null, urls, fetches };

  if (!parsedPages.length) {
    return {
      ...base,
      parseQuality: "fetch_error",
      strategies: [],
      events: [],
      recurringSchedule: [],
      coverCharge: null,
      lessonTimes: [],
      liveMusic: { mentioned: false, mentions: [] },
      compactText: "",
      error: fetches.map((f) => f.url + ": " + f.error).join("; ") || "no_url",
    };
  }

  const events = dedupeEvents(parsedPages.flatMap((p) => p.parsed.events));
  const recurringSchedule = dedupeSchedule(parsedPages.flatMap((p) => p.parsed.recurringSchedule));
  const strategies = [...new Set(parsedPages.flatMap((p) => p.parsed.strategies))];
  const hints = parsedPages.reduce((acc, p) => {
    for (const [k, v] of Object.entries(p.parsed.hints)) acc[k] = acc[k] || v;
    return acc;
  }, {});
  const cover = parsedPages.flatMap((p) => p.parsed.coverCharge || []);
  const lessons = parsedPages.flatMap((p) => p.parsed.lessonTimes || []);
  const liveMentions = parsedPages.flatMap((p) => p.parsed.liveMusic?.mentions || []);
  const compactText = parsedPages.map((p) => (parsedPages.length > 1 ? "# " + p.url + "\n" : "") + p.parsed.compactText).join("\n\n").slice(0, 5000);
  const parseQuality = computeParseQuality({ events, recurringSchedule, hints });

  return {
    ...base,
    parseQuality,
    strategies,
    events,
    recurringSchedule,
    coverCharge: cover.length ? [...new Set(cover)].slice(0, 4) : null,
    lessonTimes: [...new Set(lessons)].slice(0, 8),
    liveMusic: { mentioned: liveMentions.length > 0, mentions: [...new Set(liveMentions)].slice(0, 6) },
    hints,
    compactText,
    error: fetches.some((f) => !f.ok) ? fetches.filter((f) => !f.ok).map((f) => f.url + ": " + f.error).join("; ") : null,
  };
}
