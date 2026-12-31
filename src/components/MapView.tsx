import L, { type LatLngBoundsLiteral } from "leaflet";
import { Search, X } from "lucide-react";
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { CircleMarker, MapContainer, ZoomControl, useMap, useMapEvents } from "react-leaflet";
import "leaflet.markercluster";
import "leaflet.markercluster/dist/MarkerCluster.css";
import type { SizeTier, SpecialEvent, Venue } from "../../shared/types";
import { occurrenceLabel, type CentralNow } from "../../shared/schedule";
import { musicLabel } from "../../shared/venue-utils";
import { activeNotice } from "../../shared/notice";
import { multiDayEventTimeLabel } from "../../shared/special-event-time";
import type { BoundsBox, VenueResult } from "../lib/filters";
import { USA_VIEW } from "../lib/regions";
import { BaseMap } from "./BaseMap";
import { MapLegend } from "./MapLegend";

export interface ViewRequest {
  id: number;
  bounds?: LatLngBoundsLiteral;
  center?: [number, number];
  zoom?: number;
  maxZoom?: number;
}

interface MapViewProps {
  results: VenueResult[];
  now: CentralNow;
  dateActive: boolean;
  windowLabel: string;
  inactiveMode: "dim" | "hide";
  onInactiveModeChange: (mode: "dim" | "hide") => void;
  selectedId: string | null;
  hoverId: string | null;
  onSelect: (id: string) => void;
  viewRequest: ViewRequest | null;
  onSearchArea: (bounds: BoundsBox) => void;
  areaActive: boolean;
  onClearArea: () => void;
  /** "Near me" location, shown as a blue dot. */
  userLocation?: { lat: number; lng: number } | null;
  /** Upcoming special events rendered as distinct gold star pins. */
  specialEvents?: SpecialEvent[];
  selectedEventId?: string | null;
  hoverEventId?: string | null;
  onSelectEvent?: (event: SpecialEvent) => void;
  eventsMode?: boolean;
}

/** Distinguishes map moves the app started from ones the user made. */
interface MoveGuard {
  programmatic: boolean;
  suppress: boolean;
}

const PIN_SIZE: Record<SizeTier, number> = { large: 42, medium: 32, small: 24 };
const FLY_SECONDS = 0.8;

const ICON_LIVE =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
const ICON_STAR =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.4l2.9 6 6.6.9-4.8 4.6 1.2 6.6L12 17.3 6.1 20.5l1.2-6.6-4.8-4.6 6.6-.9L12 2.4z"/></svg>';
const ICON_DJ =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="2"/><path d="M6.6 9.6a6 6 0 0 1 3-3"/><path d="M17.4 14.4a6 6 0 0 1-3 3"/></svg>';

const iconCache = new Map<string, L.DivIcon>();

function cachedIcon(key: string, build: () => L.DivIcon): L.DivIcon {
  let icon = iconCache.get(key);
  if (!icon) {
    icon = build();
    iconCache.set(key, icon);
  }
  return icon;
}

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
}

interface PinState {
  venue: Venue;
  dim: boolean;
  possible: boolean;
  activeDate: boolean;
  selected: boolean;
  hover: boolean;
  dx: number;
  dy: number;
}

function pinIcon(p: PinState): L.DivIcon {
  const size = PIN_SIZE[p.venue.sizeTier];
  const classes = [
    "sm-pin",
    `sm-pin--${p.venue.musicType}`,
    p.dim && "sm-pin--dim",
    p.possible && "sm-pin--possible",
    p.venue.origin === "community" && "sm-pin--community",
    p.activeDate && !p.dim && "sm-pin--active-date",
    p.selected && "sm-pin--selected",
    p.hover && !p.selected && "sm-pin--hover",
  ]
    .filter(Boolean)
    .join(" ");
  const key = `${classes}|${size}|${p.dx}|${p.dy}`;
  return cachedIcon(key, () => {
    const glyph = p.venue.sizeTier === "small" || p.venue.musicType === null ? "" : p.venue.musicType === "dj" ? ICON_DJ : ICON_LIVE;
    return L.divIcon({
      className: "sm-marker",
      html: `<div class="${classes}">${glyph}</div>`,
      iconSize: [size, size],
      iconAnchor: [size / 2 - p.dx, size / 2 - p.dy],
      tooltipAnchor: [p.dx, p.dy - size / 2 - 4],
    });
  });
}

function boxFromMap(map: L.Map): BoundsBox {
  const b = map.getBounds();
  return { south: b.getSouth(), west: b.getWest(), north: b.getNorth(), east: b.getEast() };
}

interface ControllerProps {
  viewRequest: ViewRequest | null;
  onUserMove: () => void;
  guard: RefObject<MoveGuard>;
}

const USER_INPUT_EVENTS = ["pointerdown", "wheel", "touchstart", "keydown"] as const;

function MapController({ viewRequest, onUserMove, guard }: ControllerProps) {
  const map = useMap();

  useEffect(() => {
    (window as unknown as { __swingmap?: L.Map }).__swingmap = map;
    const container = map.getContainer();
    const userTookOver = () => {
      guard.current.programmatic = false;
    };
    for (const name of USER_INPUT_EVENTS) container.addEventListener(name, userTookOver, { capture: true, passive: true });
    const observer = new ResizeObserver(() => {
      guard.current.suppress = true;
      map.invalidateSize({ pan: false });
      guard.current.suppress = false;
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      for (const name of USER_INPUT_EVENTS) container.removeEventListener(name, userTookOver, { capture: true });
    };
  }, [map, guard]);

  useEffect(() => {
    if (!viewRequest) return;
    guard.current.programmatic = true;
    if (viewRequest.bounds) {
      map.flyToBounds(viewRequest.bounds, {
        padding: [56, 56],
        maxZoom: viewRequest.maxZoom ?? 12,
        duration: FLY_SECONDS,
      });
    } else if (viewRequest.center) {
      map.flyTo(viewRequest.center, viewRequest.zoom ?? Math.max(map.getZoom(), 13), { duration: FLY_SECONDS });
    }
    // Only react to new requests, not to identity changes of the same one.
  }, [viewRequest?.id]);

  useMapEvents({
    moveend() {
      if (guard.current.suppress) return;
      if (guard.current.programmatic) {
        guard.current.programmatic = false;
        return;
      }
      onUserMove();
    },
  });
  return null;
}

interface LayerProps {
  results: VenueResult[];
  now: CentralNow;
  dateActive: boolean;
  inactiveMode: "dim" | "hide";
  selectedId: string | null;
  hoverId: string | null;
  onSelect: (id: string) => void;
  windowLabel: string;
  userLocation: { lat: number; lng: number } | null;
  guard: RefObject<MoveGuard>;
}

function VenueLayer({
  results,
  now,
  dateActive,
  inactiveMode,
  selectedId,
  hoverId,
  onSelect,
  windowLabel,
  guard,
  userLocation,
}: LayerProps) {
  const map = useMap();
  const groupRef = useRef<L.MarkerClusterGroup | null>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const visible = useMemo(
    () => results.filter((r) => r.passes && r.inRegion && (inactiveMode === "dim" || r.status !== "inactive")),
    [results, inactiveMode],
  );

  // Create the leaflet.markercluster group once; warm ink/ember cluster circles.
  useEffect(() => {
    const group = L.markerClusterGroup({
      showCoverageOnHover: false,
      spiderfyOnMaxZoom: true,
      zoomToBoundsOnClick: true,
      animate: true,
      chunkedLoading: true,
      maxClusterRadius: (zoom) => (zoom <= 5 ? 70 : zoom <= 8 ? 56 : 44),
      iconCreateFunction: (cluster) => {
        const markers = cluster.getAllChildMarkers() as (L.Marker & { sdsActive?: boolean })[];
        const count = markers.length;
        const active = markers.filter((m) => m.sdsActive !== false).length;
        const shown = dateActiveRef.current ? active : count;
        const size = count >= 100 ? 52 : count >= 25 ? 46 : count >= 10 ? 40 : 36;
        const tier = count >= 25 ? "lg" : count >= 10 ? "md" : "sm";
        const empty = dateActiveRef.current && active === 0;
        return L.divIcon({
          className: "sm-marker",
          html:
            '<div class="sds-cluster sds-cluster--' + tier + (empty ? " sds-cluster--empty" : "") +
            '" style="width:' + size + "px;height:" + size + 'px"><span>' + shown + "</span></div>",
          iconSize: [size, size],
          iconAnchor: [size / 2, size / 2],
        });
      },
    });
    groupRef.current = group;
    map.addLayer(group);
    return () => {
      map.removeLayer(group);
      groupRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [map]);

  const dateActiveRef = useRef(dateActive);
  dateActiveRef.current = dateActive;

  // Rebuild markers when venues or their visual state change.
  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    const markers: L.Marker[] = [];
    for (const r of visible) {
      const { venue } = r;
      const selected = venue.id === selectedId;
      const hover = venue.id === hoverId;
      const dim = dateActive && r.status === "inactive";
      const marker = L.marker([venue.lat, venue.lng], {
        title: venue.name,
        alt: venue.name,
        icon: pinIcon({
          venue,
          dim,
          possible: r.status === "possible",
          activeDate: dateActive && r.status === "confirmed",
          selected,
          hover,
          dx: 0,
          dy: 0,
        }),
        zIndexOffset: selected ? 2000 : hover ? 1500 : dim ? -500 : venue.sizeTier === "small" ? 200 : 0,
        keyboard: true,
      }) as L.Marker & { sdsActive?: boolean };
      marker.sdsActive = r.status !== "inactive";
      const when = r.occurrence
        ? (r.status === "possible" ? "Maybe " : "") + occurrenceLabel(venue, r.occurrence.date, now)
        : dateActive
          ? "Not dancing " + windowLabel
          : venue.schedule.scheduleSummary;
      const notice = activeNotice(venue, now);
      marker.bindTooltip(
        "<strong>" + escapeHtml(venue.name) + "</strong><br />" +
          (notice ? '<span data-testid="venue-notice" style="display:block;margin:3px 0 5px;padding:4px 6px;border-radius:6px;background:#fef3c7;color:#7a5410;font-weight:600;white-space:normal;">' + escapeHtml(notice) + "</span>" : "") +
          escapeHtml(when) +
          '<br /><span style="opacity:.75">' + escapeHtml(venue.city + ", " + (venue.state || "TX")) + (venue.musicType === null ? "" : " · " + escapeHtml(musicLabel(venue.musicType))) + "</span>",
        { direction: "top", className: "swing-tooltip", opacity: 1 },
      );
      marker.on("click", () => onSelectRef.current(venue.id));
      markers.push(marker);
    }
    group.clearLayers();
    group.addLayers(markers);
  }, [visible, now, dateActive, selectedId, hoverId, windowLabel]);

  // Keep the guard referenced so programmatic moves from cluster clicks don't trigger "Search this area".
  useEffect(() => {
    const group = groupRef.current;
    if (!group) return;
    const mark = () => {
      guard.current.programmatic = true;
    };
    group.on("clusterclick animationend", mark);
    return () => {
      group.off("clusterclick animationend", mark);
    };
  }, [guard, visible]);

  if (!userLocation) return null;
  return (
    <CircleMarker
      center={[userLocation.lat, userLocation.lng]}
      radius={9}
      pathOptions={{ color: "#ffffff", weight: 3, fillColor: "#23558f", fillOpacity: 1 }}
    />
  );
}


function eventPinIcon(selected: boolean, hover: boolean, prominent: boolean): L.DivIcon {
  const size = prominent ? 36 : 30;
  const classes = [
    "sm-pin--event",
    selected && "sm-pin--selected",
    hover && !selected && "sm-pin--hover",
  ]
    .filter(Boolean)
    .join(" ");
  const key = `event|${classes}|${size}`;
  return cachedIcon(key, () =>
    L.divIcon({
      className: "sm-marker",
      html: `<div class="${classes}">${ICON_STAR}</div>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
      popupAnchor: [0, -size / 2 - 4],
      tooltipAnchor: [0, -size / 2 - 4],
    }),
  );
}

function eventPopupHtml(ev: SpecialEvent): string {
  const parts = ev.date.split("-").map(Number);
  const shortDate =
    parts.length === 3
      ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).toLocaleDateString("en-US", {
          month: "short",
          day: "numeric",
          timeZone: "UTC",
        })
      : ev.date;
  const badge = ev.tags?.includes("concert-only") ? `★ Concert only · ${shortDate}` : ev.tags?.some((t) => /^nye-\d{4}$/.test(t)) ? `★ NYE · ${shortDate}` : `★ Special Event · ${shortDate}`;
  const timeStr = [
    ev.lessonTime ? `Lesson ${ev.lessonTime}` : null,
    multiDayEventTimeLabel(ev) ?? (ev.startTime ? (ev.endTime ? `${ev.startTime}–${ev.endTime}` : ev.startTime) : null),
  ]
    .filter(Boolean)
    .join(" · ");
  const musicStr = ev.liveBand
    ? `Live Band: ${ev.liveBand}`
    : ev.musicType === "live_band"
      ? "Live Band"
      : ev.musicType === "both"
        ? "Live Band & DJ"
        : "DJ";
  const link = ev.ticketUrl || ev.website;
  const safeLink = link && /^https?:\/\//i.test(link) ? link : null;

  return (
    '<div style="min-width:210px;max-width:270px">' +
    '<div style="display:inline-block;padding:2px 8px;border-radius:999px;background:#fbefd1;border:1px solid #e0a127;color:#7a4f01;font-size:11px;font-weight:700;margin-bottom:6px">' +
    escapeHtml(badge) +
    "</div>" +
    '<div style="font-weight:700;font-size:14px;color:#1e1a16;margin-bottom:3px">' +
    escapeHtml(ev.title) +
    "</div>" +
    '<div style="font-size:12px;color:#4b433b;margin-bottom:4px">' +
    escapeHtml(ev.venueName + " · " + ev.city + ", " + ev.state) +
    "</div>" +
    (timeStr ? '<div style="font-size:12px;color:#4b433b"><strong>Time:</strong> ' + escapeHtml(timeStr) + "</div>" : "") +
    ((ev.musicType === null && !ev.liveBand)
      ? (ev.coverCharge ? '<div style="font-size:12px;color:#4b433b">' + escapeHtml(ev.coverCharge) + "</div>" : "")
      : '<div style="font-size:12px;color:#4b433b"><strong>Music:</strong> ' +
        escapeHtml(musicStr) +
        (ev.coverCharge ? " · " + escapeHtml(ev.coverCharge) : "") +
        "</div>") +
    '<div style="margin-top:8px;display:flex;flex-wrap:wrap;gap:6px;align-items:center">' +
    '<a href="/events/' +
    encodeURIComponent(ev.id) +
    '" style="display:inline-block;padding:4px 10px;border-radius:999px;background:#c4820e;color:#fff;font-size:12px;font-weight:600;text-decoration:none">Event details →</a>' +
    (safeLink
      ? '<a href="' +
        escapeHtml(safeLink) +
        '" target="_blank" rel="noopener noreferrer" style="display:inline-block;padding:3px 10px;border-radius:999px;border:1px solid #e0a127;color:#7a4f01;font-size:12px;font-weight:600;text-decoration:none">Tickets / Info ↗</a>'
      : "") +
    "</div>" +
    "</div>"
  );
}

function SpecialEventLayer({
  events,
  selectedEventId,
  hoverEventId,
  onSelectEvent,
  prominent,
}: {
  events: SpecialEvent[];
  selectedEventId: string | null;
  hoverEventId: string | null;
  onSelectEvent?: (event: SpecialEvent) => void;
  prominent: boolean;
}) {
  const map = useMap();
  const layerRef = useRef<L.LayerGroup | null>(null);
  const markersRef = useRef<Map<string, L.Marker>>(new Map());
  const onSelectRef = useRef(onSelectEvent);
  onSelectRef.current = onSelectEvent;

  useEffect(() => {
    const group = L.layerGroup();
    layerRef.current = group;
    map.addLayer(group);
    return () => {
      map.removeLayer(group);
      layerRef.current = null;
      markersRef.current.clear();
    };
  }, [map]);

  useEffect(() => {
    const group = layerRef.current;
    if (!group) return;
    group.clearLayers();
    markersRef.current.clear();
    for (const ev of events) {
      if (!Number.isFinite(ev.lat) || !Number.isFinite(ev.lng)) continue;
      const selected = ev.id === selectedEventId;
      const hover = ev.id === hoverEventId;
      const marker = L.marker([ev.lat, ev.lng], {
        title: ev.title,
        alt: `Special Event: ${ev.title}`,
        icon: eventPinIcon(selected, hover, prominent),
        zIndexOffset: selected ? 3500 : hover ? 3000 : prominent ? 2500 : 1200,
        keyboard: true,
      });
      marker.bindPopup(eventPopupHtml(ev), { className: "sds-event-popup", maxWidth: 290 });
      marker.bindTooltip(
        "<strong>★ " +
          escapeHtml(ev.title) +
          "</strong><br />" +
          escapeHtml(ev.date + " · " + ev.city + ", " + ev.state),
        { direction: "top", className: "swing-tooltip", opacity: 1 },
      );
      marker.on("click", () => onSelectRef.current?.(ev));
      group.addLayer(marker);
      markersRef.current.set(ev.id, marker);
    }
    if (selectedEventId) {
      const m = markersRef.current.get(selectedEventId);
      if (m) m.openPopup();
    }
  }, [events, selectedEventId, hoverEventId, prominent]);

  return null;
}

export function MapView(props: MapViewProps) {
  const { viewRequest, onSearchArea, areaActive, onClearArea, dateActive, inactiveMode, onInactiveModeChange } = props;
  const mapRef = useRef<L.Map | null>(null);
  const guard = useRef<MoveGuard>({ programmatic: false, suppress: false });
  const [moved, setMoved] = useState(false);

  useEffect(() => {
    if (viewRequest) setMoved(false);
  }, [viewRequest]);

  const handleSearchArea = () => {
    if (!mapRef.current) return;
    onSearchArea(boxFromMap(mapRef.current));
    setMoved(false);
  };

  return (
    <div className="relative isolate h-full w-full" data-testid="map">
      <MapContainer
        ref={mapRef}
        bounds={USA_VIEW}
        boundsOptions={{ padding: [16, 16] }}
        zoomControl={false}
        minZoom={3}
        maxZoom={18}
        zoomSnap={0.25}
        zoomDelta={0.5}
        wheelPxPerZoomLevel={90}
        worldCopyJump={false}
        className="h-full w-full"
      >
        <BaseMap />
        <ZoomControl position="bottomright" />
        <MapController viewRequest={viewRequest} onUserMove={() => setMoved(true)} guard={guard} />
        <VenueLayer
          results={props.results}
          now={props.now}
          dateActive={dateActive}
          inactiveMode={inactiveMode}
          selectedId={props.selectedId}
          hoverId={props.hoverId}
          onSelect={props.onSelect}
          windowLabel={props.windowLabel}
          userLocation={props.userLocation ?? null}
          guard={guard}
        />
        {props.specialEvents && props.specialEvents.length > 0 && (
          <SpecialEventLayer
            events={props.specialEvents}
            selectedEventId={props.selectedEventId ?? null}
            hoverEventId={props.hoverEventId ?? null}
            onSelectEvent={props.onSelectEvent}
            prominent={Boolean(props.eventsMode)}
          />
        )}
      </MapContainer>

      <div className="pointer-events-none absolute inset-x-0 top-3 z-[1000] flex justify-center px-3">
        {moved ? (
          <button
            type="button"
            onClick={handleSearchArea}
            data-testid="search-area"
            className="pointer-events-auto inline-flex items-center gap-2 rounded-full bg-ink px-4 py-2.5 text-sm font-semibold text-white shadow-[var(--shadow-pop)] transition hover:bg-ink-2 animate-pop-in"
          >
            <Search className="size-4" />
            Search this area
          </button>
        ) : areaActive ? (
          <div className="pointer-events-auto inline-flex items-center gap-1 rounded-full bg-card py-1.5 pl-4 pr-1.5 text-sm font-medium shadow-[var(--shadow-pop)] animate-pop-in">
            <span className="text-ink-2">Showing dances in this map area</span>
            <button
              type="button"
              onClick={onClearArea}
              data-testid="clear-area-map"
              className="ml-1 inline-flex items-center gap-1 rounded-full bg-paper-2 px-2.5 py-1 text-xs font-semibold text-ink hover:bg-line"
            >
              <X className="size-3.5" />
              Clear
            </button>
          </div>
        ) : null}
      </div>

      <MapLegend dateActive={dateActive} inactiveMode={inactiveMode} onInactiveModeChange={onInactiveModeChange} />
    </div>
  );
}
