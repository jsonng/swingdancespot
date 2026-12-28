import { List, Map as MapIcon } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReportInput, SpecialEvent, SubmitDanceInput, TagKind, Venue } from "../shared/types";
import type { CommunityActions } from "./components/Community";
import { ContactModal } from "./components/ContactModal";
import { DateControls } from "./components/DateControls";
import { FilterBar } from "./components/FilterBar";
import { Header } from "./components/Header";
import { MobileFilterSheet } from "./components/MobileFilterSheet";
import { MobileQuickStrip } from "./components/MobileQuickStrip";
import { filterBands } from "./components/BandList";
import { MapView, type ViewRequest } from "./components/MapView";
import { ReportModal } from "./components/ReportModal";
import { StatsPage } from "./components/StatsPage";
import { SubmitDanceModal } from "./components/SubmitDanceModal";
import { useToast } from "./components/Toasts";
import { VenueDetail, type MissingField } from "./components/VenueDetail";
import { VenueList } from "./components/VenueList";
import { BandList, ViewToggle, type BrowseView } from "./components/BandList";
import { filterSpecialEvents, SpecialEventsList } from "./components/SpecialEventsList";
import { splitVenueListSpecialEvents } from "./lib/venue-list-events";
import { Music, X } from "lucide-react";
import { ApiError } from "./lib/api";
import { activeFilterCount, computeResults, DEFAULT_FILTERS, windowLabel, type BoundsBox, type FilterState } from "./lib/filters";
import { initialMainFilters, saveMainFilters } from "./lib/filter-storage";
import { boundsOf, regionsFromVenues, venueState } from "./lib/regions";
import { useCentralNow } from "./lib/useCentralNow";
import { displayClock } from "../shared/schedule";
import { timeZoneLabel } from "../shared/states";
import { useVenueData } from "./lib/useVenueData";
import { cityViewKeyFor, sendSceneView } from "./lib/scene-view-beacon";

const isStatsPath = () => /^\/stats\/?$/.test(window.location.pathname);

/** Filters from a /stats "Browse venues" link, e.g. /?state=CA&metro=Orange%20County&view=list */
function filtersFromUrl(): FilterState {
  try {
    const params = new URLSearchParams(window.location.search);
    const state = params.get("state");
    const metro = params.get("metro");
    return {
      ...DEFAULT_FILTERS,
      state: state && /^[A-Za-z]{2}$/.test(state) ? state.toUpperCase() : null,
      metro: metro ? metro.slice(0, 120) : null,
    };
  } catch {
    return DEFAULT_FILTERS;
  }
}

function shortName(venue: Venue): string {
  return venue.name.split(/\s[—(]/)[0];
}

const NO_SPECIAL_EVENTS: SpecialEvent[] = [];

export function App() {
  const centralClock = useCentralNow();
  const toast = useToast();
  const data = useVenueData();
  // Saved filters (localStorage) restore on reload; URL filter params (e.g. /stats "Browse venues") win.
  const [filters, setFilters] = useState<FilterState>(() => {
    try {
      return initialMainFilters(window.location.search);
    } catch {
      return filtersFromUrl();
    }
  });
  // Page-level clock: the selected state's time zone, or the viewer's own zone for All USA.
  // Venue matching still uses each venue's own state zone (see nowForVenue).
  const display = useMemo(() => displayClock(centralClock, filters.state), [centralClock, filters.state]);
  const now = display.now;
  const [statsPage, setStatsPage] = useState<boolean>(isStatsPath);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [mobileTab, setMobileTab] = useState<"list" | "map">("list");
  const [inactiveMode, setInactiveMode] = useState<"dim" | "hide">("dim");
  const [viewRequest, setViewRequest] = useState<ViewRequest | null>(null);
  const [submitOpen, setSubmitOpen] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ venueId: string; field?: MissingField } | null>(null);
  const [view, setView] = useState<BrowseView>(() => {
    try {
      const v = new URLSearchParams(window.location.search).get("view");
      if (v === "events" || v === "bands") return v;
    } catch {
      // ignore
    }
    return "venues";
  });
  const [selectedEventId, setSelectedEventId] = useState<string | null>(null);
  const [hoverEventId, setHoverEventId] = useState<string | null>(null);
  /** True while a history entry we pushed for the open venue sheet is on the stack. */
  const detailHistoryRef = useRef(false);
  const [nearMe, setNearMe] = useState<"idle" | "locating" | "active">("idle");
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const fittedRef = useRef(false);

  const activeBand = filters.bandId ? (data.bands.find((b) => b.id === filters.bandId) ?? null) : null;

  const results = useMemo(() => computeResults(data.venues, filters, now), [data.venues, filters, now]);
  const dateActive = filters.dateMode !== "any";
  const label = windowLabel(filters, now);
  const selected = selectedId ? (results.all.find((r) => r.venue.id === selectedId) ?? null) : null;
  const reportVenue = reportTarget ? (data.venues.find((v) => v.id === reportTarget.venueId) ?? null) : null;

  const requestView = useCallback((request: Omit<ViewRequest, "id">) => {
    setViewRequest({ ...request, id: performance.now() });
  }, []);

  // Remember durable filters across reloads/browser restarts (transient search/date/bounds/band are not saved).
  useEffect(() => {
    saveMainFilters(filters);
  }, [filters]);

  const patchFilters = useCallback((patch: Partial<FilterState>) => setFilters((f) => ({ ...f, ...patch })), []);

  const regions = data.regions.states.length ? data.regions : regionsFromVenues(data.venues);

  // Track /stats vs / so browser Back/Forward swaps pages without a reload.
  useEffect(() => {
    const onRoute = () => setStatsPage(isStatsPath());
    window.addEventListener("popstate", onRoute);
    return () => window.removeEventListener("popstate", onRoute);
  }, []);

  // Deep link from /stats: once venues load, fit the map to the linked state/metro and drop the query string.
  const urlFiltersRef = useRef(filtersFromUrl());
  useEffect(() => {
    const linked = urlFiltersRef.current;
    if (!linked.state && !linked.metro) return;
    if (data.status !== "ready" || data.venues.length === 0) return;
    urlFiltersRef.current = DEFAULT_FILTERS;
    fittedRef.current = true;
    const venues = data.venues.filter(
      (v) => (!linked.state || venueState(v) === linked.state) && (!linked.metro || v.metro === linked.metro),
    );
    const bounds = boundsOf(venues);
    if (bounds) {
      if (venues.length === 1) requestView({ center: [venues[0].lat, venues[0].lng], zoom: 12 });
      else requestView({ bounds, maxZoom: linked.metro ? 12 : 8 });
    }
    try {
      window.history.replaceState(window.history.state, "", window.location.pathname);
    } catch {
      /* ignore */
    }
  }, [data.status, data.venues, requestView]);

  // Initial load: center smoothly on the active venues once they arrive.
  useEffect(() => {
    if (fittedRef.current || data.status !== "ready" || data.venues.length === 0) return;
    fittedRef.current = true;
    const states = new Set(data.venues.map(venueState));
    const bounds = boundsOf(data.venues);
    if (bounds) requestView({ bounds, maxZoom: states.size > 1 ? 6 : 7 });
  }, [data.status, data.venues, requestView]);

  const fitVenues = useCallback(
    (venues: Venue[], maxZoom: number) => {
      const bounds = boundsOf(venues);
      if (!bounds) return;
      if (venues.length === 1) requestView({ center: [venues[0].lat, venues[0].lng], zoom: 12 });
      else requestView({ bounds, maxZoom });
    },
    [requestView],
  );

  const goToState = useCallback(
    (state: string | null) => {
      if (state) sendSceneView("state", state);
      setFilters((f) => ({ ...f, state, metro: null, metroState: null, bounds: null, region: "all" }));
      setNearMe((s) => (s === "active" ? "idle" : s));
      fitVenues(state ? data.venues.filter((v) => venueState(v) === state) : data.venues, state ? 8 : 6);
    },
    [data.venues, fitVenues],
  );

  const goToMetro = useCallback(
    (metro: { name: string; state: string } | null) => {
      if (metro) sendSceneView("city", cityViewKeyFor(metro.name, metro.state || filters.state || ""));
      setFilters((f) => ({
        ...f,
        metro: metro?.name ?? null,
        metroState: metro && !f.state ? metro.state : null,
        bounds: null,
        region: "all",
      }));
      const state = metro?.state ?? filters.state;
      const venues = metro
        ? data.venues.filter((v) => v.metro === metro.name && (!state || venueState(v) === state))
        : filters.state
          ? data.venues.filter((v) => venueState(v) === filters.state)
          : data.venues;
      fitVenues(venues, metro ? 12 : filters.state ? 8 : 6);
    },
    [data.venues, filters.state, fitVenues],
  );

  /** City / Metro dropdown: picking a city from All USA also selects its state so both pickers agree. */
  const goToCity = useCallback(
    (city: { name: string; state: string } | null) => {
      if (!city) {
        goToMetro(null);
        return;
      }
      {
        const trackState =
          city.state === "*"
            ? (data.venues.find((v) => v.metro === city.name && venueState(v) === "DC") ? "DC" : (data.venues.find((v) => v.metro === city.name) ? venueState(data.venues.find((v) => v.metro === city.name)!) : ""))
            : city.state || filters.state || "";
        if (trackState) sendSceneView("city", cityViewKeyFor(city.name, trackState));
      }
      // "*" = a metro spanning several states (Washington, DC across DC/MD/VA): filter by metro only.
      const crossState = city.state === "*";
      setFilters((f) => ({
        ...f,
        state: crossState ? (f.state && data.venues.some((v) => v.metro === city.name && venueState(v) === f.state) ? f.state : null) : (f.state ?? city.state),
        metro: city.name,
        metroState: null,
        bounds: null,
        region: "all",
      }));
      setNearMe((s) => (s === "active" ? "idle" : s));
      const state = crossState ? null : (filters.state ?? city.state);
      fitVenues(
        data.venues.filter((v) => v.metro === city.name && (!state || venueState(v) === state)),
        12,
      );
    },
    [data.venues, filters.state, fitVenues, goToMetro],
  );

  const clearRegion = useCallback(() => {
    setFilters((f) => ({ ...f, region: "all", state: null, metro: null, metroState: null }));
  }, []);

  const locateNearMe = useCallback(() => {
    if (nearMe === "active") {
      setNearMe("idle");
      setUserLocation(null);
      fitVenues(data.venues, 6);
      return;
    }
    if (typeof navigator === "undefined" || !navigator.geolocation) {
      toast.show("Location isn't available in this browser — pick a state or metro instead.", "error");
      return;
    }
    setNearMe("locating");
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const { latitude, longitude } = pos.coords;
        setNearMe("active");
        setUserLocation({ lat: latitude, lng: longitude });
        setFilters((f) => ({ ...f, state: null, metro: null, metroState: null, bounds: null, region: "all" }));
        requestView({ center: [latitude, longitude], zoom: 10 });
        toast.show("Centered on your location — dances are sorted by distance.");
      },
      (err) => {
        setNearMe("idle");
        toast.show(
          err.code === err.PERMISSION_DENIED
            ? "Location permission was denied — pick a state or metro instead."
            : "Couldn't get your location right now — pick a state or metro instead.",
          "error",
        );
      },
      { enableHighAccuracy: false, timeout: 10_000, maximumAge: 5 * 60_000 },
    );
  }, [nearMe, data.venues, fitVenues, requestView, toast]);

  const selectVenue = useCallback(
    (id: string, fly: boolean) => {
      // Push a history entry so the phone's Back button/gesture closes the venue sheet
      // instead of leaving SwingDanceSpot.
      setSelectedId((prev) => {
        if (prev === null && !detailHistoryRef.current) {
          try {
            window.history.pushState({ ...(window.history.state ?? {}), swingdancespotVenue: id }, "");
            detailHistoryRef.current = true;
          } catch {
            /* history unavailable */
          }
        } else if (detailHistoryRef.current) {
          try {
            window.history.replaceState({ ...(window.history.state ?? {}), swingdancespotVenue: id }, "");
          } catch {
            /* ignore */
          }
        }
        return id;
      });
      const venue = data.venues.find((v) => v.id === id);
      if (fly && venue) requestView({ center: [venue.lat, venue.lng], zoom: 14 });
    },
    [data.venues, requestView],
  );

  const onSelectFromList = useCallback((id: string) => selectVenue(id, true), [selectVenue]);
  const onSelectFromMap = useCallback((id: string) => selectVenue(id, false), [selectVenue]);
  const closeDetail = useCallback(() => {
    if (detailHistoryRef.current) {
      // Pop our entry; the popstate handler clears the selection.
      window.history.back();
      return;
    }
    setSelectedId(null);
  }, []);

  useEffect(() => {
    const onPop = (event: PopStateEvent) => {
      const state = event.state as { swingdancespotVenue?: string } | null;
      if (state && typeof state.swingdancespotVenue === "string") {
        detailHistoryRef.current = true;
        setSelectedId(state.swingdancespotVenue);
        return;
      }
      detailHistoryRef.current = false;
      setSelectedId(null);
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  const openVenueFromBand = useCallback(
    (id: string) => {
      setView("venues");
      setMobileTab("list");
      // Make sure the venue isn't hidden by an active filter.
      setFilters((f) => ({ ...f, query: "", bounds: null, bandId: null, dateMode: "any" }));
      selectVenue(id, true);
    },
    [selectVenue],
  );

  const filterByBand = useCallback(
    (bandId: string) => {
      setView("venues");
      setMobileTab("list");
      setFilters((f) => ({ ...f, bandId, bounds: null, query: "" }));
      const ids = new Set(
        (data.bands.find((b) => b.id === bandId)?.gigs ?? []).map((g) => g.venueId).filter(Boolean) as string[],
      );
      const bounds = boundsOf(data.venues.filter((v) => ids.has(v.id)));
      if (bounds) requestView({ bounds, maxZoom: 12 });
    },
    [data.bands, data.venues, requestView],
  );

  const clearBand = useCallback(() => setFilters((f) => ({ ...f, bandId: null })), []);

  const actions: CommunityActions = useMemo(
    () => ({
      confirm: async (venue: Venue) => {
        try {
          const result = await data.confirm(venue.id);
          toast.show(
            result.alreadyConfirmed
              ? "You've already confirmed this one today — thanks!"
              : `Thanks! ${shortName(venue)} confirmed as still active.`,
          );
        } catch (error) {
          toast.show(error instanceof ApiError ? error.message : "Couldn't save that", "error");
        }
      },
      vote: async (venue: Venue, kind: TagKind, value: string) => {
        const previous = kind === "crowd" ? venue.community.mine.crowdVote : venue.community.mine.floorVote;
        try {
          await data.vote(venue.id, kind, value);
          const what = kind === "crowd" ? "Crowd size" : "Floor type";
          toast.show(previous === value ? `${what} vote removed.` : `${what} tagged “${value}” for ${shortName(venue)}.`);
        } catch (error) {
          toast.show(error instanceof ApiError ? error.message : "Couldn't save that", "error");
        }
      },
    }),
    [data.confirm, data.vote, toast],
  );

  const submitReport = useCallback(
    async (venue: Venue, input: ReportInput) => {
      await data.report(venue.id, input);
      toast.show("Update posted — thanks for keeping the map fresh.");
    },
    [data.report, toast],
  );

  const submitDance = useCallback(
    async (input: SubmitDanceInput) => {
      // Submissions wait in the moderation queue, so don't select or fly to them.
      const venue = await data.submit(input);
      toast.show("Submitted for review! Once approved, it will appear on SwingDanceSpot.");
      return venue;
    },
    [data.submit, toast],
  );

  const onSearchArea = useCallback((bounds: BoundsBox) => {
    setFilters((f) => ({ ...f, bounds, region: "all", state: null, metro: null, metroState: null }));
  }, []);
  const clearArea = useCallback(() => setFilters((f) => ({ ...f, bounds: null })), []);
  const clearAttributeFilters = useCallback(
    () => setFilters((f) => ({ ...f, styles: [], music: [], sizes: [], beginner: false, college: false })),
    [],
  );

  // Mobile Filters badge: every non-default filter (date, location, attributes, band, search).
  const mobileFilterCount =
    activeFilterCount(filters) +
    (filters.dateMode !== "any" ? 1 : 0) +
    (filters.state ? 1 : 0) +
    (filters.metro ? 1 : 0) +
    (filters.bounds ? 1 : 0) +
    (filters.bandId ? 1 : 0) +
    (filters.query ? 1 : 0) +
    (nearMe === "active" ? 1 : 0);
  const drawerOnlyCount =
    activeFilterCount(filters) +
    (filters.metro ? 1 : 0) +
    (filters.dateMode === "date" || filters.dateMode === "range" ? 1 : 0) +
    (filters.bounds ? 1 : 0);
  const drawerSummary = drawerOnlyCount > 0 ? `${drawerOnlyCount} more filter${drawerOnlyCount === 1 ? "" : "s"}` : null;
  const clearDrawerFilters = useCallback(
    () =>
      setFilters((f) => ({
        ...f,
        styles: [],
        music: [],
        sizes: [],
        beginner: false,
        college: false,
        metro: null,
        metroState: null,
        bounds: null,
        dateMode: f.dateMode === "date" || f.dateMode === "range" ? "any" : f.dateMode,
      })),
    [],
  );
  const clearAllMobile = useCallback(() => {
    setFilters({ ...DEFAULT_FILTERS });
    setNearMe((s) => (s === "active" ? "idle" : s));
    setUserLocation(null);
  }, []);
  /**
   * Switch browse view. Tapping the already-active Special Events pill/tab turns events OFF
   * (back to Venues), matching the toggle behaviour of the Tonight/Weekend filter pills.
   */
  const changeView = useCallback((next: BrowseView) => {
    setView((current) => (next === "events" && current === "events" ? "venues" : next));
    setMobileTab("list");
    // next === "events" while already in events toggles back to venues, so clear either way.
    setSelectedEventId(null);
  }, []);

  // Keep ?view=events / ?view=bands in sync with the browse view so leaving Events clears it
  // (otherwise a reload or shared link would snap back to the Events view).
  useEffect(() => {
    try {
      const url = new URL(window.location.href);
      const param = url.searchParams.get("view");
      if (view === "events" || view === "bands") {
        if (param === view) return;
        url.searchParams.set("view", view);
      } else {
        if (param !== "events" && param !== "bands") return;
        url.searchParams.delete("view");
      }
      window.history.replaceState(window.history.state, "", url.pathname + url.search + url.hash);
    } catch {
      // ignore
    }
  }, [view]);

  // Map pins use the same global filters as the events list (state, metro, map area, date, style, search).
  const mapSpecialEvents = useMemo(
    () => filterSpecialEvents(data.specialEvents, filters, "all", null, now),
    [data.specialEvents, filters, now],
  );

  // Venues list (default-on): matching Special Events linked to a listed venue stay as badges on that
  // venue card; every other matching event (standalone, or linked to a hidden venue) gets its own card.
  const venueListEvents = useMemo(
    () => splitVenueListSpecialEvents(mapSpecialEvents, results.listed.map((r) => r.venue.id)),
    [mapSpecialEvents, results.listed],
  );
  const venueListBadgeCount = useMemo(() => {
    let n = 0;
    for (const list of venueListEvents.badgesByVenue.values()) n += list.length;
    return n;
  }, [venueListEvents]);
  /** Mobile "List N" / filter-sheet count in Venues view: venue cards + Special Event cards shown. */
  const venueListShown = results.listed.length + venueListEvents.cards.length;

  const focusSpecialEvent = useCallback((ev: SpecialEvent) => {
    setSelectedEventId(ev.id);
    setViewRequest({ id: Date.now(), center: [ev.lat, ev.lng], zoom: 13 });
  }, []);

  /** Special Event card in the Venues list: stay in Venues view, pan the map to its gold star and open the popup. */
  const focusSpecialEventFromVenueList = useCallback((ev: SpecialEvent) => {
    setSelectedEventId(ev.id);
    setViewRequest({ id: Date.now(), center: [ev.lat, ev.lng], zoom: 13 });
    setMobileTab("map");
  }, []);

  const openSpecialEventFromVenue = useCallback((ev: SpecialEvent) => {
    setView("events");
    setSelectedId(null);
    setSelectedEventId(ev.id);
    setMobileTab("list");
    setViewRequest({ id: Date.now(), center: [ev.lat, ev.lng], zoom: 13 });
  }, []);

  const bandShown = useMemo(() => filterBands(data.bands, filters, data.venues).length, [data.bands, filters, data.venues]);

  if (statsPage) return <StatsPage />;

  return (
    <div className="flex h-dvh flex-col overflow-hidden">
      <Header
        query={filters.query}
        onQuery={(query) => patchFilters({ query })}
        onSubmitDance={() => setSubmitOpen(true)}
        onContact={() => setContactOpen(true)}
        filterCount={mobileFilterCount}
        onOpenFilters={() => setFiltersOpen(true)}
        dateControls={<DateControls filters={filters} now={now} onChange={patchFilters} />}
        filterBar={
          <>
          <MobileQuickStrip
            filters={filters}
            onChange={patchFilters}
            regions={regions}
            onState={goToState}
            onMetro={goToMetro}
            onCity={goToCity}
            onNearMe={locateNearMe}
            nearMeStatus={nearMe}
            view={view}
            venueCount={results.listed.length}
            bandCount={data.bands.length}
            eventCount={data.specialEvents.length}
            onView={changeView}
            drawerSummary={drawerSummary}
            onClearDrawerFilters={clearDrawerFilters}
          />
          <FilterBar
            filters={filters}
            onChange={patchFilters}
            regions={regions}
            onState={goToState}
            onCity={goToCity}
            onNearMe={locateNearMe}
            nearMeStatus={nearMe}
            onClear={clearAttributeFilters}
          />
          </>
        }
      />

      <main className="relative min-h-0 flex-1 md:grid md:grid-cols-[minmax(340px,400px)_1fr] md:grid-rows-[minmax(0,1fr)] lg:grid-cols-[440px_1fr] xl:grid-cols-[470px_1fr]">
        <section
          className={`absolute inset-0 z-10 flex flex-col bg-paper md:relative md:z-20 md:min-h-0 md:border-r md:border-line ${
            mobileTab === "list" ? "" : "invisible md:visible"
          } ${selectedId ? "max-md:fixed max-md:z-[1300]" : ""}`}
          aria-label="Dance list"
        >
          <ViewToggle
            view={view}
            venueCount={results.listed.length}
            bandCount={data.bands.length}
            eventCount={data.specialEvents.length}
            onChange={changeView}
          />
          {view === "events" ? (
            <SpecialEventsList
              events={data.specialEvents}
              filters={filters}
              now={now}
              status={data.status}
              selectedEventId={selectedEventId}
              onFocusEvent={focusSpecialEvent}
              onHoverEvent={setHoverEventId}
              onOpenVenue={(venueId) => {
                setView("venues");
                onSelectFromList(venueId);
              }}
              onClearGlobalFilters={() => {
                clearAttributeFilters();
                patchFilters({ query: "", region: "all", state: null, metro: null, metroState: null });
              }}
            />
          ) : view === "bands" ? (
            <BandList
              bands={data.bands}
              venues={data.venues}
              filters={filters}
              status={data.status}
              activeBandId={filters.bandId}
              onOpenVenue={openVenueFromBand}
              onFilterByBand={filterByBand}
              onClearFilters={() => {
                clearAttributeFilters();
                patchFilters({ query: "", region: "all", state: null, metro: null, metroState: null });
              }}
            />
          ) : (
          <>
          {activeBand && (
            <div className="flex shrink-0 items-center gap-2 border-b border-line bg-plum-soft/50 px-4 py-2 lg:px-5" data-testid="active-band-filter">
              <span className="text-xs font-medium text-ink-2">Venues where this band plays:</span>
              <button
                type="button"
                onClick={clearBand}
                data-testid="clear-band"
                className="inline-flex items-center gap-1 rounded-full bg-plum px-2.5 py-1 text-xs font-semibold text-white"
                aria-label={"Remove band filter " + activeBand.name}
              >
                <Music className="size-3.5" />
                {activeBand.name}
                <X className="size-3.5 opacity-80" />
              </button>
            </div>
          )}
          <div className="min-h-0 flex-1">
          <VenueList
            results={results}
            filters={filters}
            now={now}
            windowLabel={label}
            timeZoneLabel={timeZoneLabel(display.timeZone)}
            status={data.status}
            error={data.error}
            selectedId={selectedId}
            onSelect={onSelectFromList}
            onHover={setHoverId}
            actions={actions}
            onClearArea={clearArea}
            onClearRegion={clearRegion}
            onClearFilters={clearAttributeFilters}
            onAnyDay={() => patchFilters({ dateMode: "any" })}
            onRetry={data.reload}
            onSubmitDance={() => setSubmitOpen(true)}
            nearLocation={nearMe === "active" ? userLocation : null}
            specialEventsByVenue={venueListEvents.badgesByVenue}
            onOpenSpecialEvent={openSpecialEventFromVenue}
            specialEventCards={venueListEvents.cards}
            specialEventBadgeCount={venueListBadgeCount}
            selectedEventId={selectedEventId}
            onFocusSpecialEvent={focusSpecialEventFromVenueList}
            onHoverSpecialEvent={setHoverEventId}
          />
          </div>
          </>
          )}
          {selected && (
            <div className="visible">
              <VenueDetail
                result={selected}
                now={now}
                dateActive={dateActive}
                onClose={closeDetail}
                actions={actions}
                onReport={(venue, field) => setReportTarget({ venueId: venue.id, field })}
              />
            </div>
          )}
        </section>

        <section className="absolute inset-0 md:relative md:min-h-0" aria-label="Map">
          <MapView
            results={results.all}
            now={now}
            dateActive={dateActive}
            windowLabel={label}
            inactiveMode={inactiveMode}
            onInactiveModeChange={setInactiveMode}
            selectedId={selectedId}
            hoverId={hoverId}
            userLocation={nearMe === "active" ? userLocation : null}
            onSelect={onSelectFromMap}
            viewRequest={viewRequest}
            onSearchArea={onSearchArea}
            areaActive={Boolean(filters.bounds)}
            onClearArea={clearArea}
            specialEvents={view === "bands" ? NO_SPECIAL_EVENTS : mapSpecialEvents}
            selectedEventId={selectedEventId}
            hoverEventId={hoverEventId}
            onSelectEvent={(ev) => setSelectedEventId(ev.id)}
            eventsMode={view === "events"}
          />
        </section>

        <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[1100] flex justify-center pb-[env(safe-area-inset-bottom)] md:hidden">
          <div className="pointer-events-auto inline-flex rounded-full bg-ink p-1 shadow-[var(--shadow-pop)]" role="tablist">
            {(
              [
                ["list", "List", List],
                ["map", "Map", MapIcon],
              ] as const
            ).map(([key, text, Icon]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={mobileTab === key}
                data-testid={`tab-${key}`}
                onClick={() => setMobileTab(key)}
                className={`inline-flex items-center gap-1.5 rounded-full px-5 py-2 text-sm font-semibold transition ${
                  mobileTab === key ? "bg-card text-ink" : "text-white/80"
                }`}
              >
                <Icon className="size-4" />
                {text}
                {key === "list" && (
                  <span
                    className={`rounded-full px-1.5 text-xs ${mobileTab === key ? "bg-paper-2" : "bg-white/15"}`}
                    data-testid="tab-list-count"
                  >
                    {view === "events" ? mapSpecialEvents.length : view === "bands" ? bandShown : venueListShown}
                  </span>
                )}
              </button>
            ))}
          </div>
        </div>
      </main>

      <MobileFilterSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        filters={filters}
        now={now}
        onChange={patchFilters}
        regions={regions}
        onState={goToState}
        onNearMe={locateNearMe}
        nearMeStatus={nearMe}
        onClearAll={clearAllMobile}
        view={view}
        resultCount={view === "events" ? mapSpecialEvents.length : view === "bands" ? bandShown : venueListShown}
      />

      <ContactModal open={contactOpen} onClose={() => setContactOpen(false)} />
      <SubmitDanceModal open={submitOpen} onClose={() => setSubmitOpen(false)} onSubmit={submitDance} />
      <ReportModal
        venue={reportVenue}
        field={reportTarget?.field}
        onClose={() => setReportTarget(null)}
        onSubmit={submitReport}
      />
    </div>
  );
}
