import L, { type LatLngBoundsLiteral } from "leaflet";
import { Search, X } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { MapContainer, Marker, Tooltip, ZoomControl, useMap, useMapEvents } from "react-leaflet";
import Supercluster from "supercluster";
import type { SizeTier, Venue } from "../../shared/types";
import { occurrenceLabel, type CentralNow } from "../../shared/schedule";
import { musicLabel } from "../../shared/venue-utils";
import type { BoundsBox, VenueResult } from "../lib/filters";
import { boundsOf, metroShortName, TEXAS_VIEW } from "../lib/regions";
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
}

/** Distinguishes map moves the app started from ones the user made. */
interface MoveGuard {
  programmatic: boolean;
  suppress: boolean;
}

/** At or below this zoom, venues roll up into one bubble per metro. */
const METRO_ZOOM = 8;
/** Above this zoom every venue gets its own pin. */
const CLUSTER_MAX_ZOOM = 12;
const PIN_SIZE: Record<SizeTier, number> = { large: 42, medium: 32, small: 24 };
const FLY_SECONDS = 0.8;

const ICON_LIVE =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 18V5l12-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="18" cy="16" r="3"/></svg>';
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
    const glyph = p.venue.sizeTier === "small" ? "" : p.venue.musicType === "dj" ? ICON_DJ : ICON_LIVE;
    return L.divIcon({
      className: "sm-marker",
      html: `<div class="${classes}">${glyph}</div>`,
      iconSize: [size, size],
      iconAnchor: [size / 2 - p.dx, size / 2 - p.dy],
      tooltipAnchor: [p.dx, p.dy - size / 2 - 4],
    });
  });
}

type LabelSide = "below" | "left" | "right" | "above";

/** Width of the gold ring drawn around metro bubbles (box-shadow in `.sm-cluster__bubble`). */
const HALO = 5;
const metroBubbleSize = (count: number, zoom: number) =>
  zoom < 6.5 ? Math.round(28 + Math.min(count, 10) * 1.8) : Math.round(34 + Math.min(count, 10) * 2.4);
const miniBubbleSize = (count: number) => Math.round(30 + Math.min(count, 10) * 1.6);

interface ClusterIconOptions {
  count: number;
  size: number;
  label?: string;
  side?: LabelSide;
  empty: boolean;
  mini: boolean;
}

function clusterIcon({ count, size, label, side = "below", empty, mini }: ClusterIconOptions): L.DivIcon {
  const key = `cluster|${count}|${size}|${label}|${side}|${empty}|${mini}`;
  return cachedIcon(key, () => {
    const classes = ["sm-cluster", `sm-cluster--label-${side}`, empty && "sm-cluster--empty", mini && "sm-cluster--mini"]
      .filter(Boolean)
      .join(" ");
    const labelHtml = label ? `<div class="sm-cluster__label">${escapeHtml(label)}</div>` : "";
    return L.divIcon({
      className: "sm-marker",
      html: `<div class="${classes}"><div class="sm-cluster__bubble" style="font-size:${mini ? 13 : 15}px">${count}</div>${labelHtml}</div>`,
      iconSize: [size, size],
      iconAnchor: [size / 2, size / 2],
      tooltipAnchor: [0, -size / 2 - 4],
    });
  });
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const overlaps = (a: Box, b: Box) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

interface LabelItem {
  key: string;
  x: number;
  y: number;
  r: number;
  label: string;
}

/**
 * Metro bubbles sit at each metro's mean venue position, so at state-wide zooms
 * Austin, San Antonio, College Station and Houston overlap. Nudge them apart in
 * screen space; they are summaries, not exact locations.
 */
function separateBubbles<T extends { x: number; y: number; r: number }>(nodes: T[], gap = 4): T[] {
  const out = nodes.map((n) => ({ ...n }));
  for (let iteration = 0; iteration < 60; iteration++) {
    let moved = false;
    for (let i = 0; i < out.length; i++) {
      for (let j = i + 1; j < out.length; j++) {
        const a = out[i];
        const b = out[j];
        let dx = b.x - a.x;
        let dy = b.y - a.y;
        let dist = Math.hypot(dx, dy);
        if (dist < 0.01) {
          dx = Math.cos(j);
          dy = Math.sin(j);
          dist = 1;
        }
        const overlap = a.r + b.r + gap - dist;
        if (overlap <= 0) continue;
        const push = overlap / 2 + 0.5;
        a.x -= (dx / dist) * push;
        a.y -= (dy / dist) * push;
        b.x += (dx / dist) * push;
        b.y += (dy / dist) * push;
        moved = true;
      }
    }
    if (!moved) break;
  }
  return out;
}

function labelCandidates(item: LabelItem): [LabelSide, Box][] {
  const w = item.label.length * 6.8 + 18;
  const h = 20;
  return [
    ["below", { x: item.x - w / 2, y: item.y + item.r + 2, w, h }],
    ["left", { x: item.x - item.r - 5 - w, y: item.y - h / 2, w, h }],
    ["right", { x: item.x + item.r + 5, y: item.y - h / 2, w, h }],
    ["above", { x: item.x - w / 2, y: item.y - item.r - 2 - h, w, h }],
  ];
}

/**
 * Greedy placement so metro names never hide under a neighbouring bubble or
 * label, or run off the map edge. The most boxed-in bubbles choose first.
 */
function placeLabels(items: LabelItem[], viewport: { x: number; y: number }): Map<string, LabelSide> {
  // A label may overlap a neighbour's translucent halo ring, just not the bubble itself.
  const bubbles = items.map((i) => {
    const core = i.r - HALO;
    return { key: i.key, box: { x: i.x - core, y: i.y - core, w: core * 2, h: core * 2 } };
  });
  const inView = (box: Box) => box.x >= 4 && box.y >= 4 && box.x + box.w <= viewport.x - 4 && box.y + box.h <= viewport.y - 4;
  const hitsBubble = (key: string, box: Box) => bubbles.some((b) => b.key !== key && overlaps(b.box, box));
  const options = (item: LabelItem) =>
    labelCandidates(item).filter(([, box]) => inView(box) && !hitsBubble(item.key, box)).length;

  const placed: Box[] = [];
  const sides = new Map<string, LabelSide>();
  const order = items
    .map((item) => ({ item, options: options(item) }))
    .sort((a, b) => a.options - b.options || b.item.r - a.item.r);
  for (const { item } of order) {
    const candidates = labelCandidates(item);
    const clear = candidates.filter(([, box]) => !hitsBubble(item.key, box) && !placed.some((p) => overlaps(p, box)));
    const [side, box] = clear.find(([, box]) => inView(box)) ?? clear[0] ?? candidates.find(([, box]) => inView(box)) ?? candidates[0];
    placed.push(box);
    sides.set(item.key, side);
  }
  return sides;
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
}: LayerProps) {
  const map = useMap();
  const [view, setView] = useState(() => ({ zoom: map.getZoom(), bounds: map.getBounds() }));
  const syncView = () => setView({ zoom: map.getZoom(), bounds: map.getBounds() });
  useMapEvents({ moveend: syncView, zoomend: syncView, resize: syncView });

  const visible = useMemo(
    () => results.filter((r) => r.passes && r.inRegion && (inactiveMode === "dim" || r.status !== "inactive")),
    [results, inactiveMode],
  );

  const fly = useCallback(
    (target: { bounds?: LatLngBoundsLiteral; center?: [number, number]; zoom?: number }) => {
      guard.current.programmatic = true;
      if (target.bounds) map.flyToBounds(target.bounds, { padding: [64, 64], maxZoom: 13, duration: FLY_SECONDS });
      else if (target.center) map.flyTo(target.center, target.zoom ?? 13, { duration: FLY_SECONDS });
    },
    [map, guard],
  );

  const metroCenters = useMemo(() => {
    const groups = new Map<string, { lat: number; lng: number; n: number }>();
    for (const { venue } of results) {
      const g = groups.get(venue.metro) ?? { lat: 0, lng: 0, n: 0 };
      g.lat += venue.lat;
      g.lng += venue.lng;
      g.n += 1;
      groups.set(venue.metro, g);
    }
    return new Map([...groups].map(([metro, g]) => [metro, [g.lat / g.n, g.lng / g.n] as [number, number]]));
  }, [results]);

  const index = useMemo(() => {
    const sc = new Supercluster<{ id: string; active: number }, { active: number }>({
      radius: 44,
      maxZoom: CLUSTER_MAX_ZOOM,
      map: (props) => ({ active: props.active }),
      reduce: (acc, props) => {
        acc.active += props.active;
      },
    });
    sc.load(
      visible.map((r) => ({
        type: "Feature" as const,
        geometry: { type: "Point" as const, coordinates: [r.venue.lng, r.venue.lat] },
        properties: { id: r.venue.id, active: r.status === "inactive" ? 0 : 1 },
      })),
    );
    return sc;
  }, [visible]);

  const byId = useMemo(() => new Map(visible.map((r) => [r.venue.id, r])), [visible]);
  const zoom = view.zoom;

  if (zoom <= METRO_ZOOM) {
    const metros = new Map<string, VenueResult[]>();
    for (const r of visible) metros.set(r.venue.metro, [...(metros.get(r.venue.metro) ?? []), r]);
    const entries = separateBubbles(
      [...metros].map(([metro, list]) => {
        const active = list.filter((r) => r.status !== "inactive").length;
        const size = metroBubbleSize(active, zoom);
        const point = map.latLngToContainerPoint(metroCenters.get(metro)!);
        return { metro, list, active, size, x: point.x, y: point.y, r: size / 2 + HALO, label: metroShortName(metro) };
      }),
    ).map((e) => ({ ...e, center: map.containerPointToLatLng([e.x, e.y]) }));
    const sides = placeLabels(
      entries.map((e) => ({ key: e.metro, x: e.x, y: e.y, r: e.r, label: e.label })),
      map.getSize(),
    );
    return (
      <>
        {entries.map(({ metro, list, active, center, size, label }) => (
          <Marker
            key={`metro-${metro}`}
            position={center}
            icon={clusterIcon({ count: active, size, label, side: sides.get(metro), empty: active === 0, mini: false })}
            title={`${metro}: ${active} ${dateActive ? "dancing" : "recurring dances"}`}
            eventHandlers={{
              click: () => {
                const bounds = boundsOf(list.map((r) => r.venue));
                if (list.length === 1 || !bounds) fly({ center: [list[0].venue.lat, list[0].venue.lng], zoom: 13 });
                else fly({ bounds });
              },
            }}
          >
            <Tooltip direction="top" className="swing-tooltip" opacity={1}>
              <strong>{metro}</strong>
              <br />
              {dateActive
                ? `${active} of ${list.length} dancing ${windowLabel}`
                : `${list.length} recurring dance${list.length === 1 ? "" : "s"}`}
              <br />
              <span style={{ opacity: 0.7 }}>Click to zoom in</span>
            </Tooltip>
          </Marker>
        ))}
      </>
    );
  }

  const b = view.bounds.pad(0.35);
  const clusters = index.getClusters([b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], Math.round(zoom));

  const coLocated = new Map<string, string[]>();
  for (const c of clusters) {
    const props = c.properties as { cluster?: boolean; id?: string };
    if (props.cluster || !props.id) continue;
    const r = byId.get(props.id)!;
    const key = `${r.venue.lat.toFixed(5)},${r.venue.lng.toFixed(5)}`;
    coLocated.set(key, [...(coLocated.get(key) ?? []), props.id]);
  }
  const offsets = new Map<string, { dx: number; dy: number }>();
  for (const ids of coLocated.values()) {
    if (ids.length < 2) continue;
    const radius = 14 + ids.length * 4;
    ids.forEach((id, i) => {
      const angle = -Math.PI / 2 + (i * 2 * Math.PI) / ids.length;
      offsets.set(id, { dx: Math.round(Math.cos(angle) * radius), dy: Math.round(Math.sin(angle) * radius) });
    });
  }

  return (
    <>
      {clusters.map((feature) => {
        const [lng, lat] = feature.geometry.coordinates;
        const props = feature.properties as Record<string, unknown>;
        if (props.cluster) {
          const clusterId = props.cluster_id as number;
          const count = props.point_count as number;
          const active = props.active as number;
          const shown = dateActive ? active : count;
          return (
            <Marker
              key={`cluster-${clusterId}`}
              position={[lat, lng]}
              icon={clusterIcon({ count: shown, size: miniBubbleSize(count), empty: dateActive && active === 0, mini: true })}
              title={`${count} venues`}
              eventHandlers={{
                click: () => {
                  const expansion = Math.min(index.getClusterExpansionZoom(clusterId), CLUSTER_MAX_ZOOM + 1);
                  fly({ center: [lat, lng], zoom: Math.max(expansion, zoom + 1) });
                },
              }}
            >
              <Tooltip direction="top" className="swing-tooltip" opacity={1}>
                {dateActive ? `${active} of ${count} dancing ${windowLabel}` : `${count} venues here`} — click to
                expand
              </Tooltip>
            </Marker>
          );
        }
        const r = byId.get(props.id as string)!;
        const { venue } = r;
        const offset = offsets.get(venue.id) ?? { dx: 0, dy: 0 };
        const selected = venue.id === selectedId;
        const hover = venue.id === hoverId;
        const dim = dateActive && r.status === "inactive";
        return (
          <Marker
            key={venue.id}
            position={[venue.lat, venue.lng]}
            title={venue.name}
            alt={venue.name}
            icon={pinIcon({
              venue,
              dim,
              possible: r.status === "possible",
              activeDate: dateActive && r.status === "confirmed",
              selected,
              hover,
              ...offset,
            })}
            zIndexOffset={selected ? 2000 : hover ? 1500 : dim ? -500 : venue.sizeTier === "small" ? 200 : 0}
            eventHandlers={{ click: () => onSelect(venue.id) }}
          >
            <Tooltip direction="top" className="swing-tooltip" opacity={1}>
              <strong>{venue.name}</strong>
              <br />
              {r.occurrence
                ? `${r.status === "possible" ? "Maybe " : ""}${occurrenceLabel(venue, r.occurrence.date, now)}`
                : dateActive
                  ? `Not dancing ${windowLabel}`
                  : venue.schedule.scheduleSummary}
              <br />
              <span style={{ opacity: 0.75 }}>
                {musicLabel(venue.musicType)} · {venue.sizeTier} venue
              </span>
            </Tooltip>
          </Marker>
        );
      })}
    </>
  );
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
        bounds={TEXAS_VIEW}
        boundsOptions={{ padding: [24, 24] }}
        zoomControl={false}
        minZoom={5}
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
          guard={guard}
        />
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
