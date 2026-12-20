import L from "leaflet";
import type { StyleSpecification } from "maplibre-gl";
import { useEffect } from "react";
import { useMap } from "react-leaflet";

/**
 * OpenFreeMap serves OpenMapTiles vector tiles with no API key or sign-up. Its
 * Positron style is re-tinted here to match the app's warm paper palette.
 */
const STYLE_URL = "https://tiles.openfreemap.org/styles/positron";
const OPENFREEMAP_ATTRIBUTION =
  '<a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> © <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">OpenMapTiles</a> Data from <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a>';
const OSM_ATTRIBUTION = '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors';

const PAINT: Record<string, Record<string, unknown>> = {
  background: { "background-color": "#f3eee4" },
  park: { "fill-color": "#e3e8d4" },
  water: { "fill-color": "#c6d8de" },
  waterway: { "line-color": "#bdd1d8" },
  landuse_residential: { "fill-color": "#ece4d6" },
  landcover_wood: { "fill-color": "#dde4cd" },
  building: { "fill-color": "#e7decf", "fill-outline-color": "#dacfbe" },
  road_area_pier: { "fill-color": "#f3eee4" },
  road_pier: { "line-color": "#f3eee4" },
  highway_path: { "line-color": "#ece4d7" },
  highway_minor: { "line-color": "#e8dfd0" },
  highway_major_casing: { "line-color": "#dcd0bd" },
  highway_motorway_casing: { "line-color": "#d8cab4" },
  highway_motorway_bridge_casing: { "line-color": "#d8cab4" },
  tunnel_motorway_casing: { "line-color": "#d8cab4" },
  boundary_2: { "line-color": "#b4a491" },
  boundary_3: { "line-color": "#cdbfac" },
  label_state: { "text-color": "#9a8b7b" },
  label_city: { "text-color": "#3f372f" },
  label_city_capital: { "text-color": "#3f372f" },
  label_town: { "text-color": "#5a5047" },
  label_village: { "text-color": "#6a6056" },
  label_other: { "text-color": "#7d7166" },
  "highway-name-minor": { "text-color": "#7d7166" },
  "highway-name-major": { "text-color": "#7d7166" },
  water_name_point_label: { "text-color": "#5b7488" },
  water_name_line_label: { "text-color": "#5b7488" },
};

/** Road shields compare `ref_length` numerically, which logs a warning for every road without a ref. */
function guardRefLength(expr: unknown): unknown {
  if (!Array.isArray(expr)) return expr;
  if (expr[0] === "get" && expr[1] === "ref_length") return ["coalesce", expr, 99];
  return expr.map(guardRefLength);
}

let stylePromise: Promise<StyleSpecification> | null = null;

function loadWarmStyle(): Promise<StyleSpecification> {
  stylePromise ??= fetch(STYLE_URL)
    .then((res) => {
      if (!res.ok) throw new Error(`style ${res.status}`);
      return res.json() as Promise<StyleSpecification>;
    })
    .then((style) => {
      for (const layer of style.layers) {
        const overrides = PAINT[layer.id];
        const paint = ((layer as { paint?: Record<string, unknown> }).paint ??= {});
        if (overrides) Object.assign(paint, overrides);
        if (layer.type === "symbol" && "text-halo-color" in paint) paint["text-halo-color"] = "rgba(247,242,234,0.9)";
        if ("filter" in layer && layer.filter) layer.filter = guardRefLength(layer.filter) as typeof layer.filter;
      }
      return style;
    })
    .catch((error) => {
      stylePromise = null;
      throw error;
    });
  return stylePromise;
}

function supportsWebGL(): boolean {
  try {
    const canvas = document.createElement("canvas");
    return Boolean(canvas.getContext("webgl2") ?? canvas.getContext("webgl"));
  } catch {
    return false;
  }
}

export function BaseMap() {
  const map = useMap();

  useEffect(() => {
    let layer: L.Layer | null = null;
    let cancelled = false;

    const addRasterFallback = () => {
      if (cancelled) return;
      layer = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
        maxZoom: 19,
        className: "swing-tiles--raster",
        attribution: OSM_ATTRIBUTION,
      }).addTo(map);
      map.getContainer().dataset.basemap = "raster";
    };

    (async () => {
      if (!supportsWebGL()) return addRasterFallback();
      try {
        const [{ maplibreGL }, { setWorkerUrl }, { default: workerUrl }, style] = await Promise.all([
          import("@maplibre/maplibre-gl-leaflet"),
          import("maplibre-gl"),
          // MapLibre resolves its worker next to its own module, which bundling breaks.
          import("maplibre-gl/dist/maplibre-gl-worker.mjs?url"),
          loadWarmStyle(),
          import("maplibre-gl/dist/maplibre-gl.css"),
        ]);
        if (cancelled) return;
        setWorkerUrl(workerUrl);
        layer = maplibreGL({ style, attributionControl: { customAttribution: OPENFREEMAP_ATTRIBUTION } }).addTo(map);
        map.getContainer().dataset.basemap = "vector";
      } catch {
        addRasterFallback();
      }
    })();

    return () => {
      cancelled = true;
      layer?.remove();
    };
  }, [map]);

  return null;
}
