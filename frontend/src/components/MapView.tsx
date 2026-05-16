import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl, { Map as MlMap } from "maplibre-gl";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { GeoJsonLayer, IconLayer, ScatterplotLayer, PathLayer, PolygonLayer, TextLayer } from "@deck.gl/layers";
import { HeatmapLayer } from "@deck.gl/aggregation-layers";
import MapboxDraw from "@mapbox/mapbox-gl-draw";
import "@mapbox/mapbox-gl-draw/dist/mapbox-gl-draw.css";
import * as turf from "@turf/turf";
import type { Feature, FeatureCollection, Polygon } from "geojson";
import type { BBox, ChokepointEdge, ChokepointNode, DigiroadBridge, DigiroadSegment, McooCell, PopulatedPlace, SatellitePosition } from "@ipb/shared";
import { useStore, REGION_PRESETS } from "../store";
import { api } from "../api";

const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

export function MapView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MlMap | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);
  const drawRef = useRef<MapboxDraw | null>(null);

  const region = useStore((s) => s.region);
  const layers = useStore((s) => s.layers);
  const satelliteLayers = useStore((s) => s.satelliteLayers);
  const osm = useStore((s) => s.osm);
  const vessels = useStore((s) => s.vessels);
  const satellite = useStore((s) => s.satellite);
  const population = useStore((s) => s.population);
  const mcoo = useStore((s) => s.mcoo);
  const setMcoo = useStore((s) => s.setMcoo);
  const digiroad = useStore((s) => s.digiroad);
  const chokepoints = useStore((s) => s.chokepoints);
  const analysisMode = useStore((s) => s.analysisMode);
  const setCustomAoPolygon = useStore((s) => s.setCustomAoPolygon);
  const setActiveBbox = useStore((s) => s.setActiveBbox);
  const setAnalysisMode = useStore((s) => s.setAnalysisMode);

  const [mcooZoomOk, setMcooZoomOk] = useState(true);

  // Refs for debounced viewport-based MCOO refetch.
  const mcooTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mcooVersionRef = useRef(0);

  // Initialize the map once.
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;
    const preset = REGION_PRESETS[region];
    const map = new maplibregl.Map({
      container: containerRef.current,
      style: STYLE_URL,
      center: preset.center,
      zoom: preset.zoom,
    });
    map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
    map.addControl(new maplibregl.ScaleControl({ unit: "metric" }), "bottom-left");

    const overlay = new MapboxOverlay({ interleaved: false, layers: [] });
    map.addControl(overlay as unknown as maplibregl.IControl);

    // ── Drawing tool ──────────────────────────────────────────────
    const draw = new MapboxDraw({
      displayControlsDefault: false,
      controls: { polygon: true, trash: true },
    });
    map.addControl(draw as unknown as maplibregl.IControl, "top-left");

    function handleDrawChange() {
      const fc = draw.getAll();
      if (fc.features.length > 0) {
        const poly = fc.features[fc.features.length - 1] as Feature<Polygon>;
        // Delete any older polygons, keep only the latest.
        for (let i = 0; i < fc.features.length - 1; i++) {
          draw.delete(fc.features[i].id as string);
        }
        useStore.getState().setCustomAoPolygon(poly);
        const bbox = turf.bbox(poly) as BBox;
        useStore.getState().setActiveBbox(bbox);
        useStore.getState().setAnalysisMode("custom");
      }
    }

    function handleDrawDelete() {
      const fc = draw.getAll();
      if (fc.features.length === 0) {
        // Revert to current preset
        const st = useStore.getState();
        st.setCustomAoPolygon(null);
        st.setActiveBbox(REGION_PRESETS[st.region].bbox);
        st.setAnalysisMode("preset");
      }
    }

    map.on("draw.create", handleDrawChange);
    map.on("draw.update", handleDrawChange);
    map.on("draw.delete", handleDrawDelete);

    map.on("zoom", () => setMcooZoomOk(map.getZoom() >= 7));

    // ── Viewport-based MCOO refetching ────────────────────────────
    function refreshMcoo() {
      const zoom = map.getZoom();
      if (zoom < 7) return;
      const bounds = map.getBounds();
      const sw = bounds.getSouthWest();
      const ne = bounds.getNorthEast();
      const bbox: BBox = [sw.lng, sw.lat, ne.lng, ne.lat];

      const latSpan = ne.lat - sw.lat;
      const lonSpan = ne.lng - sw.lng;
      const resolution = mcooResolution(zoom, latSpan, lonSpan);

      const ver = ++mcooVersionRef.current;
      api.mcoo(bbox, resolution)
        .then((data) => { if (ver === mcooVersionRef.current) setMcoo(data); })
        .catch(() => {});
    }

    map.on("moveend", () => {
      if (mcooTimerRef.current) clearTimeout(mcooTimerRef.current);
      mcooTimerRef.current = setTimeout(refreshMcoo, 800);
    });

    mapRef.current = map;
    overlayRef.current = overlay;
    drawRef.current = draw;

    return () => {
      if (mcooTimerRef.current) clearTimeout(mcooTimerRef.current);
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
      drawRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fly to new region when the user changes presets; clear drawn polygon.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (analysisMode === "preset") {
      const preset = REGION_PRESETS[region];
      map.flyTo({ center: preset.center, zoom: preset.zoom, essential: true });
      drawRef.current?.deleteAll();
    }
  }, [region, analysisMode]);

  // ── Memoised per-dataset deck.gl layers ────────────────────────
  // Each layer group only rebuilds when its own data changes, so AIS
  // polling no longer forces MCOO / roads / satellite re-creation.

  const mcooLayer = useMemo(() => {
    if (!(layers.mcoo && mcoo?.grid.length && mcooZoomOk)) return [];
    return [
      new PolygonLayer({
        id: "mcoo-grid",
        data: mcoo.grid,
        getPolygon: (d: McooCell) => [
          [d.bounds[0], d.bounds[1]],
          [d.bounds[2], d.bounds[1]],
          [d.bounds[2], d.bounds[3]],
          [d.bounds[0], d.bounds[3]],
        ],
        getFillColor: (d: McooCell) => mcooColor(d.classification),
        getLineColor: [0, 0, 0, 20],
        getLineWidth: 1,
        lineWidthMinPixels: 0.5,
        filled: true,
        stroked: true,
        pickable: true,
      }),
    ];
  }, [layers.mcoo, mcoo, mcooZoomOk]);

  const popLayer = useMemo(() => {
    if (!(layers.population && population?.places.length)) return [];
    return [
      new HeatmapLayer({
        id: "population-heatmap",
        data: population.places,
        getPosition: (d: PopulatedPlace) => [d.lon, d.lat] as [number, number],
        getWeight: (d: PopulatedPlace) => d.population,
        radiusPixels: 60,
        intensity: 1,
        threshold: 0.05,
        colorRange: [
          [255, 255, 178],
          [254, 204, 92],
          [253, 141, 60],
          [240, 59, 32],
          [189, 0, 38],
          [128, 0, 38],
        ],
      }),
    ];
  }, [layers.population, population]);

  const osmLayers = useMemo(() => {
    const out: any[] = [];
    if (layers.landuse && osm.landuse) {
      out.push(
        new GeoJsonLayer({
          id: "osm-landuse",
          data: osm.landuse as FeatureCollection,
          stroked: true,
          filled: false,
          getLineColor: (f: Feature) => landuseColor(f.properties),
          getLineWidth: 2,
          lineWidthMinPixels: 1,
        }),
      );
    }
    if (layers.roads && osm.roads) {
      out.push(
        new GeoJsonLayer({
          id: "osm-roads",
          data: osm.roads as FeatureCollection,
          stroked: true,
          getLineColor: (f: Feature) => roadColor(f.properties),
          getLineWidth: (f: Feature) => roadWidth(f.properties),
          lineWidthMinPixels: 1,
          pickable: true,
        }),
      );
    }
    if (layers.bridges && osm.bridges) {
      out.push(
        new GeoJsonLayer({
          id: "osm-bridges",
          data: osm.bridges as FeatureCollection,
          stroked: true,
          filled: true,
          getLineColor: [255, 184, 74, 255],
          getFillColor: [255, 184, 74, 80],
          getLineWidth: 4,
          lineWidthMinPixels: 3,
          pointRadiusMinPixels: 5,
          pickable: true,
        }),
      );
    }
    if (layers.infrastructure && osm.infrastructure) {
      out.push(
        new GeoJsonLayer({
          id: "osm-infra",
          data: osm.infrastructure as FeatureCollection,
          pointRadiusMinPixels: 5,
          getFillColor: (f: Feature) => infraColor(f.properties),
          getLineColor: [255, 255, 255, 200],
          stroked: true,
          getLineWidth: 1,
          pickable: true,
        }),
      );
    }
    return out;
  }, [layers.landuse, layers.roads, layers.bridges, layers.infrastructure, osm]);

  const aisLayer = useMemo(() => {
    if (!(layers.ais && vessels.length > 0)) return [];
    return [
      new IconLayer({
        id: "ais-vessels",
        data: vessels,
        getPosition: (v) => v.position.geometry.coordinates as [number, number],
        getSize: 16,
        getColor: [78, 161, 255, 230],
        getIcon: () => "marker",
        iconAtlas:
          "data:image/svg+xml;utf8," +
          encodeURIComponent(
            `<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32"><circle cx="16" cy="16" r="6" fill="white"/></svg>`,
          ),
        iconMapping: { marker: { x: 0, y: 0, width: 32, height: 32, mask: true } },
        pickable: true,
      }),
    ];
  }, [layers.ais, vessels]);

  const satLayers = useMemo(() => {
    if (!(layers.satellites && satellite?.positions.length)) return [];
    const tracksBySat = new Map<number, SatellitePosition[]>();
    for (const pos of satellite.positions) {
      let arr = tracksBySat.get(pos.satId);
      if (!arr) { arr = []; tracksBySat.set(pos.satId, arr); }
      arr.push(pos);
    }
    const { trackSegments, projectedSegments } = Array.from(tracksBySat.entries()).reduce(
      (out, [satId, positions]) => {
        const pastPositions = positions.filter((pos) => pos.phase === "past" || pos.phase === "current");
        const futurePositions = positions.filter(
          (pos) => pos.phase === "current" || pos.phase === "future",
        );
        out.trackSegments.push(...buildSatelliteSegments(satId, pastPositions, "toward-end"));
        out.projectedSegments.push(
          ...buildSatelliteSegments(satId, futurePositions, "from-start").filter(
            (_, index) => index % 30 < 18,
          ),
        );
        return out;
      },
      {
        trackSegments: [] as SatelliteTrackSegment[],
        projectedSegments: [] as SatelliteTrackSegment[],
      },
    );
    const currentPositions = Array.from(tracksBySat.values())
      .map((arr) => arr.find((pos) => pos.phase === "current"))
      .filter((pos): pos is SatellitePosition => pos != null);
    return [
      ...(satelliteLayers.path
        ? [
            new PathLayer({
              id: "satellite-track-glow",
              data: trackSegments,
              getPath: (d) => d.path as [number, number][],
              getColor: (d) => withAlpha(satTrackColor(d.satName), trackGlowAlpha(d.fade)),
              getWidth: 7,
              widthMinPixels: 5,
              pickable: false,
              jointRounded: true,
              capRounded: true,
            }),
            new PathLayer({
              id: "satellite-tracks",
              data: trackSegments,
              getPath: (d) => d.path as [number, number][],
              getColor: (d) => withAlpha(satTrackColor(d.satName), trackAlpha(d.fade)),
              getWidth: 2,
              widthMinPixels: 2,
              pickable: true,
              jointRounded: true,
              capRounded: true,
            }),
          ]
        : []),
      ...(satelliteLayers.trajectory
        ? [
            new PathLayer({
              id: "satellite-projected-trajectory-glow",
              data: projectedSegments,
              getPath: (d) => d.path as [number, number][],
              getColor: (d) => withAlpha(satTrackColor(d.satName), projectedTrackGlowAlpha(d.fade)),
              getWidth: 7,
              widthMinPixels: 5,
              pickable: false,
              jointRounded: true,
              capRounded: true,
            }),
            new PathLayer({
              id: "satellite-projected-trajectory",
              data: projectedSegments,
              getPath: (d) => d.path as [number, number][],
              getColor: (d) => withAlpha(satTrackColor(d.satName), projectedTrackAlpha(d.fade)),
              getWidth: 2,
              widthMinPixels: 2,
              pickable: false,
              jointRounded: true,
              capRounded: true,
            }),
          ]
        : []),
      new ScatterplotLayer({
        id: "satellite-marker-halo",
        data: currentPositions,
        getPosition: (d) => [d.lon, d.lat] as [number, number],
        getFillColor: withAlpha(SATELLITE_MARKER_COLOR, 45),
        getRadius: 18,
        radiusMinPixels: 14,
        radiusMaxPixels: 20,
        pickable: false,
      }),
      new IconLayer({
        id: "satellite-current-pos",
        data: currentPositions,
        getPosition: (d) => [d.lon, d.lat] as [number, number],
        getColor: SATELLITE_MARKER_COLOR,
        getIcon: () => "satellite",
        getSize: 24,
        sizeMinPixels: 22,
        sizeMaxPixels: 28,
        iconAtlas: SATELLITE_ICON_ATLAS,
        iconMapping: {
          satellite: { x: 0, y: 0, width: 64, height: 64, mask: true },
        },
        pickable: true,
      }),
      new TextLayer({
        id: "satellite-labels",
        data: currentPositions,
        getPosition: (d) => [d.lon, d.lat] as [number, number],
        getText: (d) => shortSatelliteName(d.satName),
        getColor: [230, 237, 247, 240],
        getSize: 12,
        sizeMinPixels: 11,
        sizeMaxPixels: 13,
        getPixelOffset: [18, 0],
        getTextAnchor: "start",
        getAlignmentBaseline: "center",
        background: true,
        getBackgroundColor: [11, 18, 32, 210],
        backgroundPadding: [5, 3],
        outlineWidth: 0,
        pickable: false,
      }),
    ];
  }, [layers.satellites, satelliteLayers.path, satelliteLayers.trajectory, satellite]);

  const digiroadLayers = useMemo(() => {
    if (!(layers.digiroad && digiroad)) return [];
    const out: any[] = [];
    if (digiroad.segments.length > 0) {
      out.push(
        new PathLayer({
          id: "digiroad-roads",
          data: digiroad.segments,
          getPath: (d: DigiroadSegment) => d.geometry as [number, number][],
          getColor: (d: DigiroadSegment) => digiroadRoadColor(d.roadClass),
          getWidth: (d: DigiroadSegment) => digiroadRoadWidth(d.roadClass),
          widthMinPixels: 1,
          pickable: true,
          jointRounded: true,
          capRounded: true,
        }),
      );
    }
    if (digiroad.bridges.length > 0) {
      out.push(
        new ScatterplotLayer({
          id: "digiroad-bridges",
          data: digiroad.bridges,
          getPosition: (d: DigiroadBridge) => [d.lon, d.lat] as [number, number],
          getFillColor: (d: DigiroadBridge) =>
            d.loadCapacity != null && d.loadCapacity < 60
              ? [255, 100, 60, 220]   // restricted bridge
              : [255, 184, 74, 220],  // normal bridge
          getRadius: 8,
          radiusMinPixels: 4,
          radiusMaxPixels: 12,
          pickable: true,
          stroked: true,
          getLineColor: [255, 255, 255, 200],
          getLineWidth: 2,
          lineWidthMinPixels: 1,
        }),
      );
    }
    return out;
  }, [layers.digiroad, digiroad]);

  const chokepointLayers = useMemo(() => {
    if (!(layers.chokepoints && chokepoints)) return [];
    const out: any[] = [];
    if (chokepoints.edges.length > 0) {
      out.push(
        new PathLayer({
          id: "chokepoint-edges",
          data: chokepoints.edges,
          getPath: (d: ChokepointEdge) => d.path,
          getColor: (d: ChokepointEdge) => chokepointEdgeColor(d.normalizedScore),
          getWidth: (d: ChokepointEdge) => 2 + d.normalizedScore * 6,
          widthMinPixels: 2,
          pickable: true,
          jointRounded: true,
          capRounded: true,
        }),
      );
    }
    if (chokepoints.nodes.length > 0) {
      out.push(
        new ScatterplotLayer({
          id: "chokepoint-nodes",
          data: chokepoints.nodes,
          getPosition: (d: ChokepointNode) => [d.lon, d.lat] as [number, number],
          getFillColor: (d: ChokepointNode) => chokepointNodeColor(d.normalizedScore),
          getRadius: (d: ChokepointNode) => 6 + d.normalizedScore * 14,
          radiusMinPixels: 5,
          radiusMaxPixels: 18,
          pickable: true,
          stroked: true,
          getLineColor: [255, 255, 255, 220],
          getLineWidth: 2,
          lineWidthMinPixels: 1,
        }),
      );
    }
    return out;
  }, [layers.chokepoints, chokepoints]);

  // Push all memoised layers to the overlay in render order.
  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    overlay.setProps({
      layers: [...mcooLayer, ...popLayer, ...osmLayers, ...digiroadLayers, ...chokepointLayers, ...aisLayer, ...satLayers],
    });
  }, [mcooLayer, popLayer, osmLayers, digiroadLayers, chokepointLayers, aisLayer, satLayers]);

  return <div ref={containerRef} className="map-container" style={{ width: "100%", height: "100%" }} />;
}

// --- MCOO resolution by zoom level ---
// Maps zoom level to a target cell size, capped at MAX_CELLS total.

function mcooResolution(zoom: number, latSpan: number, lonSpan: number): number {
  // Target cell size in degrees (~real-world metres at 60°N):
  let target: number;
  if (zoom >= 13) target = 0.0005;      // ~50 m
  else if (zoom >= 12) target = 0.001;   // ~100 m
  else if (zoom >= 11) target = 0.002;   // ~200 m
  else if (zoom >= 10) target = 0.005;   // ~500 m
  else if (zoom >= 9) target = 0.01;     // ~1 km
  else target = 0.02;                     // ~2 km

  // Never exceed ~1 500 cells to keep response times reasonable.
  const MAX_CELLS = 1500;
  const minRes = Math.sqrt((latSpan * lonSpan) / MAX_CELLS);
  return Math.max(target, minRes);
}

// --- styling helpers ---

function roadColor(p: any): [number, number, number, number] {
  switch (p?.highway) {
    case "motorway":
    case "trunk":
      return [255, 100, 80, 230];
    case "primary":
      return [255, 180, 80, 230];
    case "secondary":
      return [255, 220, 120, 220];
    case "tertiary":
      return [220, 220, 220, 200];
    default:
      return [180, 180, 180, 180];
  }
}

function roadWidth(p: any): number {
  switch (p?.highway) {
    case "motorway":
    case "trunk":
      return 4;
    case "primary":
      return 3;
    case "secondary":
      return 2;
    default:
      return 1;
  }
}

function infraColor(p: any): [number, number, number, number] {
  if (p?.amenity === "hospital" || p?.amenity === "clinic") return [255, 90, 90, 230];
  if (p?.amenity === "fuel") return [255, 184, 74, 230];
  if (p?.amenity === "police" || p?.amenity === "fire_station") return [78, 161, 255, 230];
  if (p?.power) return [220, 220, 80, 230];
  if (p?.aeroway === "aerodrome") return [180, 120, 255, 230];
  if (p?.man_made === "communications_tower") return [120, 220, 200, 230];
  return [200, 200, 200, 200];
}

function landuseColor(p: any): [number, number, number, number] {
  if (p?.landuse === "forest" || p?.natural === "wood") return [60, 160, 80, 200];
  if (p?.landuse === "wetland" || p?.natural === "wetland") return [120, 180, 200, 200];
  if (p?.natural === "water") return [60, 120, 220, 200];
  if (p?.landuse === "military") return [255, 80, 80, 220];
  if (p?.landuse === "industrial") return [180, 140, 60, 180];
  if (p?.landuse === "residential") return [220, 180, 140, 180];
  return [160, 160, 160, 160];
}

function satTrackColor(name: string): [number, number, number, number] {
  const n = name.toUpperCase();
  if (n.includes("COSMOS") || n.includes("LACROSSE")) return [255, 100, 100, 220]; // Military = red
  if (n.includes("SENTINEL")) return [80, 200, 100, 220]; // Earth resources = green
  if (n.includes("NOAA") || n.includes("METOP")) return [100, 180, 255, 220]; // Weather = blue
  if (n.includes("ISS") || n.includes("STATION")) return [255, 200, 80, 220]; // ISS = gold
  return [200, 180, 255, 200]; // Other = lavender
}

const SATELLITE_MARKER_COLOR: [number, number, number, number] = [118, 124, 136, 235];

const SATELLITE_ICON_ATLAS =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
      <g fill="white">
        <rect x="24" y="22" width="16" height="20" rx="4"/>
        <rect x="7" y="24" width="13" height="16" rx="2"/>
        <rect x="44" y="24" width="13" height="16" rx="2"/>
        <rect x="18" y="30" width="7" height="4" rx="2"/>
        <rect x="39" y="30" width="7" height="4" rx="2"/>
        <path d="M31 18h2v-7h-2z"/>
        <circle cx="32" cy="9" r="3"/>
        <path d="M28 43h8l5 10H23z"/>
      </g>
    </svg>`,
  );

function withAlpha(
  [r, g, b]: [number, number, number, number],
  alpha: number,
): [number, number, number, number] {
  return [r, g, b, alpha];
}

function trackAlpha(fade: number): number {
  return Math.round(8 + 247 * fade ** 2);
}

function trackGlowAlpha(fade: number): number {
  return Math.round(2 + 78 * fade ** 2);
}

function projectedTrackAlpha(fade: number): number {
  return Math.round(35 + 185 * fade ** 2);
}

function projectedTrackGlowAlpha(fade: number): number {
  return Math.round(10 + 70 * fade ** 2);
}

function shortSatelliteName(name: string): string {
  return name
    .replace(/\s*\([^)]*\)\s*/g, " ")
    .replace(/^SPACE STATION$/i, "ISS")
    .trim();
}

interface SatelliteTrackSegment {
  satId: number;
  satName: string;
  path: [number, number][];
  fade: number;
}

function buildSatelliteSegments(
  satId: number,
  positions: SatellitePosition[],
  fadeDirection: "from-start" | "toward-end",
): SatelliteTrackSegment[] {
  return positions.slice(0, -1).map((pos, index) => ({
    satId,
    satName: pos.satName,
    path: [
      [pos.lon, pos.lat],
      [positions[index + 1].lon, positions[index + 1].lat],
    ],
    fade:
      fadeDirection === "from-start"
        ? 1 - index / Math.max(1, positions.length - 1)
        : (index + 1) / Math.max(1, positions.length - 1),
  }));
}

function mcooColor(c: string): [number, number, number, number] {
  switch (c) {
    case "go":      return [76, 175, 80, 90];
    case "slow-go": return [255, 193, 7, 110];
    case "no-go":   return [244, 67, 54, 130];
    default:        return [128, 128, 128, 60];
  }
}

function digiroadRoadColor(roadClass: number): [number, number, number, number] {
  switch (roadClass) {
    case 1: return [255, 80, 60, 230];    // Motorway
    case 2: return [255, 140, 60, 230];   // Trunk road
    case 3: return [255, 200, 80, 220];   // Regional main road
    case 4: return [220, 220, 130, 210];  // Connecting road
    case 5: return [200, 200, 200, 200];  // Minor connecting road
    case 6: return [180, 180, 220, 190];  // Street
    default: return [150, 150, 150, 160]; // Private/forest/path
  }
}

function digiroadRoadWidth(roadClass: number): number {
  switch (roadClass) {
    case 1: return 5;
    case 2: return 4;
    case 3: return 3;
    case 4: return 2;
    default: return 1;
  }
}

/** Chokepoint node color: yellow → red by normalized centrality. */
function chokepointNodeColor(norm: number): [number, number, number, number] {
  const r = Math.round(255);
  const g = Math.round(255 * (1 - norm * 0.7));
  const b = Math.round(60 * (1 - norm));
  return [r, g, b, 230];
}

/** Chokepoint edge color: orange → red by normalized centrality. */
function chokepointEdgeColor(norm: number): [number, number, number, number] {
  const r = Math.round(255);
  const g = Math.round(180 * (1 - norm * 0.7));
  const b = Math.round(40);
  return [r, g, b, Math.round(150 + norm * 80)];
}
