import type { SpecialEvent } from "../shared/types";
import { haversineMiles, eventsWithinMiles, NEARBY_EVENTS_RADIUS_MILES } from "../shared/geo";
import { stateName } from "../shared/states";
import { eventShareUrl, eventTimeZone, googleCalendarUrl, localToday } from "./event-calendar";
import { eventStatus } from "./event-ld";

function esc(value: string | null | undefined): string {
  return String(value ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
}

export interface NearbyEvent {
  event: SpecialEvent;
  distanceMiles: number;
}

/** Strictly upcoming in the event's local time; unlike listings, do not retain yesterday's events. */
export function selectNearbyEvents(
  current: SpecialEvent,
  events: readonly SpecialEvent[],
  now: Date = new Date(),
): { items: NearbyEvent[]; fallback: boolean } {
  const todayByZone = new Map<string, string>();
  const seen = new Set<string>([current.id]);
  const upcoming = events.filter((e) => {
    if (seen.has(e.id)) return false;
    seen.add(e.id);
    if (eventStatus(e, e.title) === "https://schema.org/EventCancelled") return false;
    const tz = eventTimeZone(e);
    let today = todayByZone.get(tz);
    if (!today) {
      today = localToday(tz, now);
      todayByZone.set(tz, today);
    }
    return (e.endDate && e.endDate > e.date ? e.endDate : e.date) >= today;
  });
  const chrono = (a: SpecialEvent, b: SpecialEvent) =>
    a.date.localeCompare(b.date) || a.title.localeCompare(b.title) || a.id.localeCompare(b.id);
  upcoming.sort(chrono);

  const nearby: NearbyEvent[] = eventsWithinMiles(current, upcoming, NEARBY_EVENTS_RADIUS_MILES).slice(0, 6);
  if (nearby.length >= 3) return { items: nearby, fallback: false };

  const included = new Set(nearby.map((n) => n.event.id));
  const state = (current.state || "TX").toUpperCase();
  const extra = upcoming
    .filter((e) => !included.has(e.id) && (e.state || "TX").toUpperCase() === state)
    .slice(0, 6 - nearby.length)
    .map((event) => ({ event, distanceMiles: haversineMiles(current, event) }));
  const items = [...nearby, ...extra].sort((a, b) => chrono(a.event, b.event));
  return { items, fallback: extra.length > 0 };
}

function formatDate(date: string): string {
  const d = new Date(date + "T00:00:00Z");
  if (Number.isNaN(d.getTime())) return date;
  return d.toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

function distanceText(miles: number): string {
  if (!Number.isFinite(miles)) return "";
  if (miles === 0) return "0 mi away";
  if (miles < 1) return Math.max(0.1, Math.round(miles * 10) / 10).toFixed(1) + " mi away";
  return Math.round(miles) + " mi away";
}

const CSS = [
  ".event-actions{display:flex;flex-wrap:wrap;align-items:center;gap:10px;margin-top:10px}",
  ".event-actions .btn,.event-calendar-options .btn{font-family:inherit;line-height:1.4;cursor:pointer;border:1px solid transparent;min-height:44px;max-width:100%}",
  ".event-actions .btn-secondary,.event-calendar-options .btn-secondary{border-color:var(--border)}",
  ".event-calendar-options{display:flex;flex-wrap:wrap;gap:10px;padding:12px;background:var(--surface-warm);border-radius:12px}",
  ".event-calendar-options[hidden]{display:none}",
  ".event-actions :focus-visible,.event-calendar-options :focus-visible,.nearby-events a:focus-visible{outline:3px solid var(--accent);outline-offset:3px}",
  ".event-share-status{font-size:.88rem;font-weight:600;color:var(--badge-green-ink)}",
  ".nearby-events{margin-top:12px}",
  ".nearby-events .nearby-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;list-style:none;padding:0;margin:0 0 16px}",
  ".nearby-events .card{min-width:0;overflow-wrap:anywhere;padding:16px}",
  ".nearby-events .badge{white-space:normal;align-self:flex-start}",
  ".nearby-events .card-title a{display:inline-block;padding:2px 0}",
  "@media(max-width:800px){.nearby-events .nearby-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}",
  "@media(max-width:600px){.nearby-events .nearby-grid{grid-template-columns:minmax(0,1fr)}.event-calendar-options .btn{width:100%;justify-content:center}}",
].join("");

export function renderEventActions(e: SpecialEvent): string {
  const title = esc(e.title);
  const google = googleCalendarUrl(e);
  const icsPath = "/events/" + encodeURIComponent(e.id) + ".ics";
  const calendar = google
    ? '<button type="button" class="btn" id="event-calendar-toggle" aria-expanded="false" aria-controls="event-calendar-options" aria-label="Add ' + title + ' to calendar"><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" focusable="false"><rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 11h18"/></svg>Add to Calendar</button>'
    : "";
  return '<style>' + CSS + '</style>' +
    '<div class="event-actions" role="group" aria-label="Save or share this event">' +
    calendar +
    '<button type="button" class="btn btn-secondary" id="event-share" data-share-url="' + esc(eventShareUrl(e)) + '" data-share-title="' + title + '" aria-label="Share ' + title + '">' +
    '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true" focusable="false"><path d="M4 12v7a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2v-7M16 6l-4-4-4 4M12 2v13"/></svg>Share</button>' +
    '<span id="event-share-status" class="event-share-status" role="status" aria-live="polite"></span>' +
    '</div>' +
    (google
      ? '<div id="event-calendar-options" class="event-calendar-options" role="group" aria-label="Calendar options" hidden>' +
        '<a class="btn btn-secondary" href="' + esc(google) + '" target="_blank" rel="noopener noreferrer" aria-label="Add ' + title + ' to Google Calendar (opens in a new tab)">Google Calendar</a>' +
        '<a class="btn btn-secondary" href="' + esc(icsPath) + '" type="text/calendar" aria-label="Download ' + title + ' calendar file (.ics) for Apple Calendar, Outlook, and other apps">Apple / Outlook (.ics)</a>' +
        '</div><noscript><style>#event-calendar-options[hidden]{display:flex}#event-calendar-toggle,#event-share{display:none}</style></noscript>'
      : "");
}

export function renderNearbyEvents(e: SpecialEvent, events: readonly SpecialEvent[], now: Date = new Date()): string {
  const { items, fallback } = selectNearbyEvents(e, events, now);
  const state = stateName((e.state || "TX").toUpperCase());
  const cards = items.map(({ event: n, distanceMiles }) => {
    const date = n.endDate && n.endDate > n.date
      ? formatDate(n.date) + " – " + formatDate(n.endDate)
      : formatDate(n.date);
    const distance = distanceText(distanceMiles);
    const href = "/events/" + esc(encodeURIComponent(n.id));
    return '<li><article class="card" style="height:100%">' +
      '<span class="badge badge-event">' + esc(date) + '</span>' +
      '<h3 class="card-title"><a href="' + href + '">' + esc(n.title) + '</a></h3>' +
      '<p class="meta">' + esc(n.city) + ', ' + esc(n.state || "TX") + (distance ? ' · ' + esc(distance) : '') + '</p>' +
      '</article></li>';
  }).join("");
  return '<section class="nearby-events" aria-labelledby="nearby-events-heading" data-testid="nearby-events">' +
    '<h2 id="nearby-events-heading">More swing events near ' + esc(e.city) + '</h2>' +
    (fallback ? '<p class="meta" style="margin-bottom:12px">There are few upcoming events within 30 miles, so we included other events in ' + esc(state) + '.</p>' : '') +
    (cards ? '<ul class="nearby-grid">' + cards + '</ul>' : '<p class="meta" style="margin-bottom:12px">No other upcoming special events are listed nearby right now.</p>') +
    '<a class="btn btn-secondary" href="/events">See all upcoming special events</a>' +
    '</section>';
}

const SCRIPT = [
  '(function(){',
  'var toggle=document.getElementById("event-calendar-toggle"),panel=document.getElementById("event-calendar-options");',
  'if(toggle&&panel){',
  'function setOpen(open){panel.hidden=!open;toggle.setAttribute("aria-expanded",open?"true":"false");}',
  'toggle.addEventListener("click",function(){setOpen(panel.hidden);});',
  'document.addEventListener("keydown",function(ev){if(ev.key==="Escape"&&!panel.hidden){setOpen(false);toggle.focus();}});',
  'document.addEventListener("click",function(ev){if(!panel.hidden&&!panel.contains(ev.target)&&!toggle.contains(ev.target))setOpen(false);});',
  '}',
  'var share=document.getElementById("event-share"),status=document.getElementById("event-share-status"),timer;',
  'if(!share||!status)return;',
  'function say(message){clearTimeout(timer);status.textContent=message;timer=setTimeout(function(){status.textContent="";},4000);}',
  'function copied(ok,url){if(ok){say("Link copied");}else{window.prompt("Copy this event link:",url);}}',
  'function legacyCopy(url){var area=document.createElement("textarea");area.value=url;area.setAttribute("readonly","");area.style.position="fixed";area.style.opacity="0";document.body.appendChild(area);area.select();var ok=false;try{ok=document.execCommand("copy");}catch(err){}document.body.removeChild(area);share.focus();copied(ok,url);}',
  'function copy(url){if(navigator.clipboard&&navigator.clipboard.writeText){try{navigator.clipboard.writeText(url).then(function(){copied(true,url);},function(){legacyCopy(url);});}catch(err){legacyCopy(url);}}else{legacyCopy(url);}}',
  'share.addEventListener("click",function(){',
  'var url=share.getAttribute("data-share-url"),title=share.getAttribute("data-share-title");',
  'var mobile=/Android|iPhone|iPad|iPod|Mobile/i.test(navigator.userAgent)||(navigator.platform==="MacIntel"&&navigator.maxTouchPoints>1);',
  'if(mobile&&navigator.share){try{navigator.share({title:title,url:url}).catch(function(err){if(!err||err.name!=="AbortError")copy(url);});}catch(err){copy(url);}}else{copy(url);}',
  '});',
  '})();',
].join("");

export function renderEventActionsScript(): string {
  return "<script>" + SCRIPT + "<\/script>";
}
