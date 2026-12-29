import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { Band, BandGig, SpecialEvent, Venue } from "../shared/types";
import {
  citySlug, groupDirectory, renderCityPageHtml, renderEventDetailHtml,
  renderEventsPageHtml, renderStatePageHtml,
} from "../worker/seo";
import { admissionPrice, DEFAULT_EVENT_IMAGE } from "../worker/event-ld";

type Ld = Record<string, any>;

function eventsIn(html: string): Ld[] {
  const out: Ld[] = [];
  const walk = (value: unknown) => {
    if (Array.isArray(value)) value.forEach(walk);
    else if (value && typeof value === "object") {
      const obj = value as Ld;
      if (obj["@type"] === "DanceEvent") out.push(obj);
      Object.values(obj).forEach(walk);
    }
  };
  for (const m of html.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)) walk(JSON.parse(m[1]));
  return out;
}

function event(overrides: Partial<SpecialEvent> = {}): SpecialEvent {
  return {
    id: "test-event", title: "Test Swing Event", eventType: "holiday_dance",
    organizer: "Test Organizer", venueName: "Test Hall", venueId: null,
    city: "Austin", metro: "Austin", state: "TX", address: "1 Main St, Austin, TX 78701",
    lat: 30.27, lng: -97.74, date: "2027-12-31", endDate: null, lessonTime: null,
    startTime: "9:00 PM", endTime: "1:00 AM", timezone: "America/Chicago",
    styles: ["Lindy Hop"], musicType: "live_band", liveBand: "Test Orchestra",
    coverCharge: "$15", ageLimit: null, ticketUrl: "https://tickets.example.com/test",
    website: "https://organizer.example.com/", description: "A swing dance.",
    tags: [], lastVerified: "2026-12-28", ...overrides,
  };
}
function band(gigs: BandGig[] = [], overrides: Partial<Band> = {}): Band {
  return {
    id: "test-band", name: "Test Orchestra", city: "Austin", metro: "Austin", state: "TX",
    styles: ["Lindy Hop"], subgenre: "Big band", bio: null, members: [],
    website: "https://band.example.com/", instagram: null, gigs, sourceUrl: null, lastVerified: null,
    ...overrides,
  };
}
function venue(overrides: Partial<Venue> = {}): Venue {
  return {
    id: "test-venue", name: "Test Hall", organizer: "Hall Organizer", city: "Austin", metro: "Austin",
    state: "TX", address: "1 Main St, Austin, TX 78701", lat: 30.27, lng: -97.74,
    venueType: "dance_hall", sizeTier: "large", crowdSizeLabel: null, floorType: null,
    styles: ["Lindy Hop"], musicType: "live_band", musicNotes: null,
    schedule: { frequency: "weekly", daysOfWeek: [5], lessonTime: null, socialTime: "8:00 PM", scheduleSummary: "Fridays" },
    beginnerLesson: false, lessonNotes: null, coverCharge: "$99", ageLimit: null, parkingNotes: null,
    website: null, calendarUrl: null, sourcePlatform: "test", lastVerified: "2026-12-28",
    youtubeVideos: [], description: null, origin: "seed", submittedAt: null,
    community: {} as Venue["community"], ...overrides,
  };
}
function gig(overrides: Partial<BandGig> = {}): BandGig {
  return {
    venueId: "test-venue", venueName: "Test Hall", city: "Austin", frequency: "one-off",
    dayOfWeek: "Friday", startTime: "20:00", endTime: "00:00",
    scheduleText: "Friday, December 31, 2027", cover: "Free", notes: null, ...overrides,
  };
}
const detail = (e: SpecialEvent, past = false, bands: Band[] = []) =>
  eventsIn(renderEventDetailHtml(e, { past, venue: null, bands }))[0];

function pages(v: Venue, b: Band, extraVenues: Venue[] = []): Ld[][] {
  const home = v.state === b.state ? v : venue({ id: "home", state: b.state, city: b.city, metro: b.metro });
  const dir = groupDirectory([home], [b]);
  const state = dir.stateMap.get(b.state)!;
  const city = dir.cityMap.get(citySlug(home.city, home.state))!;
  // City pages include gigs in that city, so align the city for test rendering.
  if (home !== v) city.city = b.gigs[0]?.city ?? city.city;
  return [
    eventsIn(renderStatePageHtml(state, { extraVenues })),
    eventsIn(renderCityPageHtml(city, state, { extraVenues })),
  ];
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-06-01T12:00:00Z"));
});
afterAll(() => vi.useRealTimers());

describe("special event JSON-LD", () => {
  it("emits consistent complete data on the events list and detail page", () => {
    const e = event();
    const b = band();
    const listed = eventsIn(renderEventsPageHtml([e], [b]))[0];
    const one = detail(e, false, [b]);
    const { "@context": context, ...rest } = one;
    expect(context).toBe("https://schema.org");
    expect(listed).toEqual(rest);
    expect(one).toMatchObject({
      image: [DEFAULT_EVENT_IMAGE],
      startDate: "2027-12-31T21:00:00-06:00",
      endDate: "2028-01-01T01:00:00-06:00",
      eventStatus: "https://schema.org/EventScheduled",
      eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
      location: {
        "@type": "Place",
        address: { "@type": "PostalAddress", streetAddress: e.address, addressLocality: "Austin", addressRegion: "TX", postalCode: "78701", addressCountry: "US" },
      },
      organizer: { "@type": "Organization", name: "Test Organizer", url: "https://organizer.example.com/" },
      performer: { "@type": "MusicGroup", name: "Test Orchestra", url: "https://band.example.com/" },
      offers: {
        "@type": "Offer", url: "https://tickets.example.com/test",
        availability: "https://schema.org/InStock", price: "15", priceCurrency: "USD",
      },
    });
    expect(one.offers).not.toHaveProperty("validFrom");
  });

  it("prefers an event's own image and makes it absolute", () => {
    const e = { ...event(), image: "/images/dance.jpg" } as SpecialEvent;
    expect(detail(e).image).toEqual(["https://swingdancespot.com/images/dance.jpg"]);
    expect(renderEventDetailHtml(e, { past: false, venue: null })).toContain('property="og:image" content="https://swingdancespot.com/images/dance.jpg"');
    const bad = { ...event(), image: "javascript:alert(1)" } as SpecialEvent;
    expect(detail(bad).image).toEqual([DEFAULT_EVENT_IMAGE]);
  });

  it("preserves multi-day ends and uses only the date when the end time is unknown", () => {
    expect(detail(event({ endTime: null })).endDate).toBe("2027-12-31");
    expect(detail(event({ endDate: "2028-01-02", endTime: null })).endDate).toBe("2028-01-02");
    expect(detail(event({ endDate: "2028-01-02", endTime: "5:00 PM (Sun)" })).endDate).toBe("2028-01-02T17:00:00-06:00");
    // March 14, 2027 is the start of daylight saving time in the US.
    const dst = detail(event({ date: "2027-03-13", startTime: "11:00 PM", endTime: "3:00 AM" }));
    expect(dst.startDate).toBe("2027-03-13T23:00:00-06:00");
    expect(dst.endDate).toBe("2027-03-14T03:00:00-05:00");
    const unknown = detail(event({ startTime: null, endTime: null }));
    expect(unknown.startDate).toBe("2027-12-31");
    expect(unknown.endDate).toBe("2027-12-31");
  });

  it("does not invent performers or prices", () => {
    for (const liveBand of [null, "Live jazz and swing", "Live music on 5 nights"]) {
      expect(detail(event({ liveBand }))).not.toHaveProperty("performer");
    }
    const multiple = detail(event({ liveBand: "First Band (Fri Dec 31); Second Band (Sat Jan 1)" }));
    expect(multiple.performer).toEqual([
      { "@type": "MusicGroup", name: "First Band" },
      { "@type": "MusicGroup", name: "Second Band" },
    ]);
    const unknown = detail(event({ coverCharge: "TBA (2026 edition: $15)", ticketUrl: null, website: null }));
    expect(unknown.offers).toEqual({
      "@type": "Offer", url: "https://swingdancespot.com/events/test-event",
      availability: "https://schema.org/InStock",
    });
    expect(detail(event({ coverCharge: "Free admission" })).offers).toMatchObject({ price: "0", priceCurrency: "USD" });
  });

  it("uses recorded ticket tiers, skips expired prices and reflects sold-out tickets", () => {
    expect(admissionPrice("$10 members / $20 non-members", "2027-12-31")).toBe("20");
    expect(admissionPrice("$12 advance (by May 1) / $18 door", "2027-12-31")).toBe("18");
    expect(admissionPrice("$25–$40 depending on seating", "2027-12-31")).toBe("25");
    expect(admissionPrice("Donations", "2027-12-31")).toBeNull();
    expect(admissionPrice("Free parking", "2027-12-31")).toBeNull();
    expect(detail(event({ coverCharge: "$160 per person (sold out)" })).offers.availability).toBe("https://schema.org/SoldOut");
    expect(detail(event({ coverCharge: "Online tickets sold out; limited door entry from $100" })).offers.availability).toBe("https://schema.org/LimitedAvailability");
    expect(detail(event(), true).offers).toMatchObject({
      availability: "https://schema.org/Discontinued", price: "15",
    });
    const sale = { ...event(), ticketsValidFrom: "2027-05-01T10:00:00-05:00" } as SpecialEvent;
    expect(detail(sale).offers.validFrom).toBe("2027-05-01T10:00:00-05:00");
    expect(detail(event({ tags: ["cancelled"] })).eventStatus).toBe("https://schema.org/EventCancelled");
  });
});

describe("band gig JSON-LD", () => {
  it("adds image, dates, venue, organizer, performer and offers on city and state pages", () => {
    for (const list of pages(venue(), band([gig()]))) {
      expect(list).toHaveLength(1);
      expect(list[0]).toMatchObject({
        image: [DEFAULT_EVENT_IMAGE],
        startDate: "2027-12-31T20:00:00-06:00",
        endDate: "2028-01-01T00:00:00-06:00",
        eventStatus: "https://schema.org/EventScheduled",
        eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
        location: { "@type": "Place", address: { "@type": "PostalAddress", streetAddress: "1 Main St, Austin, TX 78701" } },
        organizer: { "@type": "Organization", name: "Hall Organizer" },
        performer: { "@type": "MusicGroup", name: "Test Orchestra", url: "https://band.example.com/" },
        offers: { "@type": "Offer", price: "0", priceCurrency: "USD", availability: "https://schema.org/InStock" },
      });
    }
  });

  it("uses selected dates only when the gig names one specific occurrence", () => {
    const render = (g: BandGig) => pages(venue(), band([g]))[0][0];
    const selected = render(gig({ frequency: "select_dates", scheduleText: "Fri Dec 31, 2027", endTime: null, cover: null }));
    expect(selected.startDate).toBe("2027-12-31T20:00:00-06:00");
    expect(selected.endDate).toBe("2027-12-31");
    expect(selected.offers).not.toHaveProperty("price");

    const range = render(gig({ scheduleText: "January 8–10, 2027", startTime: null, endTime: null }));
    expect(range).toMatchObject({ startDate: "2027-01-08", endDate: "2027-01-10" });

    expect(render(gig({ frequency: "select_dates", scheduleText: "Occasional show (updated Dec 18, 2027)." }))).not.toHaveProperty("startDate");
    const weekly = render(gig({ frequency: "weekly", scheduleText: "Every Friday" }));
    expect(weekly).not.toHaveProperty("startDate");
    expect(weekly.eventSchedule).toMatchObject({ startTime: "20:00", endTime: "00:00" });
  });

  it("uses the actual venue location for out-of-state and relocated gigs", () => {
    const away = venue({ id: "away", state: "ME", city: "Portland", address: "2 Main St, Portland, ME 04101" });
    const awayGig = gig({ venueId: "away", city: "Portland" });
    for (const list of pages(away, band([awayGig]), [away])) {
      expect(list[0].location.address).toMatchObject({ addressLocality: "Portland", addressRegion: "ME", addressCountry: "US" });
      expect(list[0].startDate).toBe("2027-12-31T20:00:00-05:00");
    }
    const moved = pages(venue(), band([gig({ city: "El Paso", notes: "10 Main St, El Paso, TX 79901" })]))[0][0];
    expect(moved.location.address).toMatchObject({ streetAddress: "10 Main St, El Paso, TX 79901", addressLocality: "El Paso", addressRegion: "TX" });
    expect(moved.startDate).toBe("2027-12-31T20:00:00-07:00");

    const noSite = pages(venue(), band([gig({ venueId: null, cover: null })], { website: null }))[0][0];
    expect(noSite.performer).not.toHaveProperty("url");
    expect(noSite.offers.url).toBe("https://swingdancespot.com/states/texas");
    expect(noSite).not.toHaveProperty("organizer");
  });
});
