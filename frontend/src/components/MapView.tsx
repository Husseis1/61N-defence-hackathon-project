import { useEffect, useMemo, useRef, useState } from "react";
import maplibregl, { Map as MlMap } from "maplibre-gl";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { GeoJsonLayer, IconLayer, ScatterplotLayer, PathLayer, PolygonLayer, TextLayer } from "@deck.gl/layers";
import { HeatmapLayer } from "@deck.gl/aggregation-layers";
// @ts-ignore — deck.gl extensions package
import { PathStyleExtension } from "@deck.gl/extensions";
import * as turf from "@turf/turf";
import Supercluster from "supercluster";
import ms from "milsymbol";
import type { Feature, FeatureCollection, Polygon } from "geojson";
import type { AisTrackPoint, AisVessel, BBox, CellTower, ChokepointEdge, ChokepointNode, DigiroadBridge, DigiroadSegment, DigiroadTunnel, FlightState, MilitaryUnit, RailSegment, RailStation, McooCell, PopulatedPlace, SatellitePosition, RadioType, ScenarioEntity } from "@ipb/shared";
import { useStore, REGION_PRESETS, towerKey } from "../store";
import { api } from "../api";
import type { ViewshedCell } from "../api";
import { FINNISH_UNIT_TYPES, ECHELON_LABELS, AFFILIATION_EMOJI } from "../data/finnishUnitTypes";

const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";
/** Global RGB DEM tiles for `setTerrain` (Mapbox-style terrain-RGB encoding). */
const TERRAIN_SOURCE_ID = "ipb-terrain-dem";
const TERRAIN_TILES = ["https://demotiles.maplibre.org/terrain-tiles/{z}/{x}/{y}.png"] as const;
const BUILDINGS_SOURCE_ID = "ipb-openfreemap-buildings";
const BUILDINGS_LAYER_ID = "ipb-3d-buildings";
const OPENFREEMAP_VECTOR_SOURCE_URL = "https://tiles.openfreemap.org/planet";

function apply3dBuildings(map: MlMap, enabled: boolean) {
  try {
    if (enabled) ensure3dBuildingsLayer(map);
    if (map.getLayer(BUILDINGS_LAYER_ID)) {
      map.setLayoutProperty(BUILDINGS_LAYER_ID, "visibility", enabled ? "visible" : "none");
    }
  } catch {
    /* vector source or style not ready yet */
  }
}

function ensure3dBuildingsLayer(map: MlMap) {
  if (!map.getSource(BUILDINGS_SOURCE_ID)) {
    map.addSource(BUILDINGS_SOURCE_ID, {
      type: "vector",
      url: OPENFREEMAP_VECTOR_SOURCE_URL,
    });
  }
  if (map.getLayer(BUILDINGS_LAYER_ID)) return;

  const firstSymbolLayerId = map.getStyle().layers?.find((layer) =>
    layer.type === "symbol" && "text-field" in (layer.layout ?? {}),
  )?.id;

  map.addLayer(
    {
      id: BUILDINGS_LAYER_ID,
      source: BUILDINGS_SOURCE_ID,
      "source-layer": "building",
      type: "fill-extrusion",
      minzoom: 13,
      filter: ["!=", ["get", "hide_3d"], true],
      paint: {
        "fill-extrusion-color": "#cbd5e1",
        "fill-extrusion-height": [
          "interpolate",
          ["linear"],
          ["zoom"],
          13,
          0,
          15,
          ["coalesce", ["get", "render_height"], 8],
        ],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": 0.82,
      },
    },
    firstSymbolLayerId,
  );
}

export function MapView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MlMap | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);

  const region = useStore((s) => s.region);
  const layers = useStore((s) => s.layers);
  const satelliteLayers = useStore((s) => s.satelliteLayers);
  const maritimeLayers = useStore((s) => s.maritimeLayers);
  const facilityLayers = useStore((s) => s.facilityLayers);
  const roadNetworkLayers = useStore((s) => s.roadNetworkLayers);
  const osm = useStore((s) => s.osm);
  const vessels = useStore((s) => s.vessels);
  const flights = useStore((s) => s.flights);
  const satellite = useStore((s) => s.satellite);
  const population = useStore((s) => s.population);
  const mcoo = useStore((s) => s.mcoo);
  const setMcoo = useStore((s) => s.setMcoo);
  const digiroad = useStore((s) => s.digiroad);
  const chokepoints = useStore((s) => s.chokepoints);
  const celltowers = useStore((s) => s.celltowers);
  const selectedTowerKeys = useStore((s) => s.selectedTowerKeys);
  const toggleTowerSelection = useStore((s) => s.toggleTowerSelection);
  const clearTowerSelection = useStore((s) => s.clearTowerSelection);
  const viewshed = useStore((s) => s.viewshed);
  const setViewshed = useStore((s) => s.setViewshed);
  const viewshedLoading = useStore((s) => s.viewshedLoading);
  const setViewshedLoading = useStore((s) => s.setViewshedLoading);
  const units = useStore((s) => s.units);
  const unitsVisible = useStore((s) => s.unitsVisible);
  const unitPlacementPending = useStore((s) => s.unitPlacementPending);
  const analysisMode = useStore((s) => s.analysisMode);
  const setCustomAoPolygon = useStore((s) => s.setCustomAoPolygon);
  const setActiveBbox = useStore((s) => s.setActiveBbox);
  const setAnalysisMode = useStore((s) => s.setAnalysisMode);
  const mapViewMode = useStore((s) => s.mapViewMode);
  const scenarioPlayback = useStore((s) => s.scenarioPlayback);

  const [mcooZoomOk, setMcooZoomOk] = useState(true);
  const [clusterZoom, setClusterZoom] = useState(8);
  const [mapZoom, setMapZoom] = useState(REGION_PRESETS[region].zoom);
  const [playbackNow, setPlaybackNow] = useState(0);

  // Refs for debounced viewport-based MCOO refetch.
  const mcooTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const mcooVersionRef = useRef(0);
  const lastMcooBboxRef = useRef<[number, number, number, number] | null>(null);
  const zoomRef = useRef(8);
  /** Set to true by deck.gl layer onClick; consumed by map click handler to skip clear. */
  const deckClickedRef = useRef(false);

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

    const overlay = new MapboxOverlay({
      interleaved: false,
      layers: [],
      getTooltip: ({ object, layer }: any) => {
        if (!object || !layer) return null;
        // Cluster tooltip
        if (layer.id === "celltower-clusters") {
          return {
            html: `<div class="deck-tooltip-content">
              <div class="deck-tooltip-title">📡 Tower Cluster</div>
              <div><b>Towers:</b> ${object.count}</div>
              <div><b>Dominant:</b> ${object.dominantRadio}</div>
              <div style="color:#93a4c1;font-size:10px;margin-top:4px">Click to zoom in</div>
            </div>`,
            style: {},
          };
        }
        // Individual tower tooltip (only when zoomed in)
        if (layer.id === "celltower-icons") {
          if (zoomRef.current < 10) return null;
          const t = object as CellTower;
          return {
            html: `<div class="deck-tooltip-content">
              <div class="deck-tooltip-title">📡 Cell Tower</div>
              <div><b>Radio:</b> ${t.radio}</div>
              <div><b>Range:</b> ${(t.range / 1000).toFixed(1)} km</div>
              ${t.operator ? `<div><b>Operator:</b> ${t.operator}</div>` : ""}
              ${t.averageSignalStrength != null ? `<div><b>Signal:</b> ${t.averageSignalStrength} dBm</div>` : ""}
              <div><b>Samples:</b> ${t.samples}</div>
              <div style="color:#93a4c1;font-size:10px;margin-top:4px">MCC:${t.mcc} MNC:${t.mnc} LAC:${t.lac}</div>
            </div>`,
            style: {},
          };
        }
        // Military unit tooltip
        if (layer.id === "military-units") {
          const u = object as MilitaryUnit;
          const unitType = FINNISH_UNIT_TYPES.find((t) => t.key === u.unitTypeKey);
          const emoji = AFFILIATION_EMOJI[u.affiliation] ?? "⚪";
          return {
            html: `<div class="deck-tooltip-content">
              <div class="deck-tooltip-title">${emoji} ${u.label || unitType?.finnishName || "Unit"}</div>
              <div><b>Type:</b> ${unitType?.finnishName ?? u.unitTypeKey} (${unitType?.englishName ?? ""})</div>
              <div><b>Affiliation:</b> ${u.affiliation}</div>
              <div><b>Echelon:</b> ${ECHELON_LABELS[u.echelon] ?? u.echelon}</div>
              <div style="color:#93a4c1;font-size:10px;margin-top:4px">${u.lat.toFixed(4)}°N ${u.lon.toFixed(4)}°E</div>
              <div style="color:#93a4c1;font-size:10px">Right-click to remove</div>
            </div>`,
            style: {},
          };
        }
        return mapTooltip({ object, layer });
      },
    });
    map.addControl(overlay as unknown as maplibregl.IControl);

    // Clear cell tower selection when clicking empty map area; also handles unit placement
    map.on("click", (e) => {
      // If a deck.gl layer handled this click, skip clearing.
      if (deckClickedRef.current) {
        deckClickedRef.current = false;
        return;
      }
      const st = useStore.getState();
      // Unit placement mode: drop a unit at the clicked location
      if (st.unitPlacementPending) {
        st.addUnit({
          ...st.unitPlacementPending,
          id: crypto.randomUUID(),
          lon: e.lngLat.lng,
          lat: e.lngLat.lat,
        });
        // Keep placement mode active so user can place multiple units
        return;
      }
      st.clearTowerSelection();
    });

    // Right-click → viewshed analysis from this point
    map.on("contextmenu", (e) => {
      e.preventDefault();
      const { lng, lat } = e.lngLat;
      const st = useStore.getState();
      st.setViewshedLoading(true);
      st.setViewshed(null);
      api.viewshed(lat, lng, 5000, 2).then(
        (v) => { st.setViewshed(v); st.setViewshedLoading(false); },
        () => { st.setViewshedLoading(false); },
      );
    });

    map.on("zoom", () => {
      const z = map.getZoom();
      setMcooZoomOk(z >= 7);
      zoomRef.current = z;
      setClusterZoom(Math.floor(z));
      setMapZoom(z);
    });

    // ── Viewport-based MCOO refetching ────────────────────────────
    function refreshMcoo() {
      const zoom = map.getZoom();
      if (zoom < 7) return;
      const bounds = map.getBounds();
      const sw = bounds.getSouthWest();
      const ne = bounds.getNorthEast();
      const bbox: BBox = [sw.lng, sw.lat, ne.lng, ne.lat];

      // Skip if viewport hasn't meaningfully changed (>20% shift)
      const prev = lastMcooBboxRef.current;
      if (prev) {
        const pLatSpan = prev[3] - prev[1];
        const pLonSpan = prev[2] - prev[0];
        const latShift = Math.abs((bbox[1] + bbox[3]) / 2 - (prev[1] + prev[3]) / 2);
        const lonShift = Math.abs((bbox[0] + bbox[2]) / 2 - (prev[0] + prev[2]) / 2);
        if (latShift < pLatSpan * 0.2 && lonShift < pLonSpan * 0.2) return;
      }

      const latSpan = ne.lat - sw.lat;
      const lonSpan = ne.lng - sw.lng;
      const resolution = mcooResolution(zoom, latSpan, lonSpan);

      lastMcooBboxRef.current = bbox as [number, number, number, number];
      const ver = ++mcooVersionRef.current;
      api.mcoo(bbox, resolution)
        .then((data) => { if (ver === mcooVersionRef.current) setMcoo(data); })
        .catch(() => {});
    }

    map.on("moveend", () => {
      if (mcooTimerRef.current) clearTimeout(mcooTimerRef.current);
      mcooTimerRef.current = setTimeout(refreshMcoo, 2000);
    });

    function applyTerrain() {
      const isTerrain = useStore.getState().mapViewMode === "terrain";
      if (!isTerrain) return;
      if (map.getSource(TERRAIN_SOURCE_ID)) return;
      // Do not call setFog here: incorrect fog with some styles fills the screen black.
      map.addSource(TERRAIN_SOURCE_ID, {
        type: "raster-dem",
        tiles: [...TERRAIN_TILES],
        tileSize: 256,
        maxzoom: 12,
        encoding: "mapbox",
        attribution: '<a href="https://earth.jaxa.jp/">AW3D30 (JAXA)</a> via MapLibre demotiles',
      });
      const exaggeration = useStore.getState().layers.terrain3d ? 2 : 1.35;
      map.setTerrain({ source: TERRAIN_SOURCE_ID, exaggeration });
    }

    function onStyleReady() {
      try {
        applyTerrain();
      } catch {
        /* terrain not supported or style conflict */
      }
      apply3dBuildings(map, useStore.getState().layers.buildings);
    }

    // Wait until the base style has painted; applying terrain too early can glitch with vector styles.
    if (map.isStyleLoaded()) {
      map.once("idle", onStyleReady);
    } else {
      map.once("style.load", () => {
        map.once("idle", onStyleReady);
      });
    }

    mapRef.current = map;
    overlayRef.current = overlay;

    return () => {
      if (mcooTimerRef.current) clearTimeout(mcooTimerRef.current);
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Terrain exaggeration (sidebar) when 3D terrain mode is active.
  useEffect(() => {
    const map = mapRef.current;
    if (!map || mapViewMode !== "terrain") return;
    if (!map.isStyleLoaded() || !map.getSource(TERRAIN_SOURCE_ID)) return;
    try {
      map.setTerrain({
        source: TERRAIN_SOURCE_ID,
        exaggeration: layers.terrain3d ? 2 : 1.35,
      });
    } catch {
      /* ignore */
    }
  }, [layers.terrain3d, mapViewMode]);

  // Use an explicit OpenFreeMap extrusion layer instead of depending on basemap style internals.
  useEffect(() => {
    const map = mapRef.current;
    if (!map?.isStyleLoaded()) return;
    apply3dBuildings(map, layers.buildings);
  }, [layers.buildings]);

  // Fly to new region when the user changes presets.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const preset = REGION_PRESETS[region];
    map.flyTo({ center: preset.center, zoom: preset.zoom, essential: true });
  }, [region]);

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
          filled: true,
          getFillColor: (f: Feature) => landuseFillColor(f.properties),
          getLineColor: (f: Feature) => landuseColor(f.properties),
          getLineWidth: 2,
          lineWidthMinPixels: 1,
          pickable: true,
        }),
      );
    }
    if (layers.waterways && osm.waterways) {
      out.push(
        new GeoJsonLayer({
          id: "osm-waterways",
          data: osm.waterways as FeatureCollection,
          stroked: true,
          filled: false,
          getLineColor: (f: Feature) => waterwayColor(f.properties),
          getLineWidth: (f: Feature) => waterwayWidth(f.properties),
          lineWidthMinPixels: 1,
          lineWidthMaxPixels: 8,
          pickable: true,
        }),
      );
    }
    if (layers.infrastructure && osm.infrastructure) {
      // Filter features by facility sub-layer toggles
      const facilityVisible = (f: Feature): boolean => {
        const p = f.properties;
        if (p?.amenity === "hospital" || p?.amenity === "clinic") return facilityLayers.hospitals;
        if (p?.amenity === "fuel") return facilityLayers.fuel;
        if (p?.amenity === "police") return facilityLayers.police;
        if (p?.amenity === "fire_station") return facilityLayers.fire;
        if (p?.aeroway === "aerodrome") return facilityLayers.airports;
        if (p?.man_made === "communications_tower") return facilityLayers.comms;
        if (p?.amenity === "drinking_water" || p?.man_made === "water_tower" || p?.man_made === "water_works" || p?.man_made === "reservoir_covered") return facilityLayers.water;
        if (p?.military) return facilityLayers.military;
        if (p?.power) return facilityLayers.power;
        return true;
      };

      const visibleFeatures = osm.infrastructure.features.filter(facilityVisible);

      // Split infrastructure into non-power and power features
      const nonPowerFeatures = visibleFeatures.filter(
        (f: Feature) => !f.properties?.power,
      );
      const powerFeatures = visibleFeatures.filter(
        (f: Feature) => !!f.properties?.power,
      );

      // Non-power infrastructure (hospitals, police, airports, etc.)
      if (nonPowerFeatures.length > 0) {
        out.push(
          new IconLayer({
            id: "osm-infra-icons",
            data: nonPowerFeatures,
            getPosition: (f: Feature) => featureLabelPosition(f),
            getIcon: (f: Feature) => infraIconName(f.properties),
            getSize: 28,
            sizeMinPixels: 22,
            sizeMaxPixels: 36,
            iconAtlas: FACILITY_ICON_ATLAS,
            iconMapping: FACILITY_ICON_MAPPING,
            getColor: (f: Feature) => infraColor(f.properties),
            pickable: true,
          }),
        );
      }

      // Power plants & generators (not towers)
      const powerPlantFeatures = powerFeatures.filter(
        (f: Feature) => f.properties?.power !== "tower",
      );
      // Power towers — only show when zoomed in (dense at low zoom)
      const powerTowerFeatures = powerFeatures.filter(
        (f: Feature) => f.properties?.power === "tower",
      );

      if (powerPlantFeatures.length > 0) {
        out.push(
          new IconLayer({
            id: "osm-power-icons",
            data: powerPlantFeatures,
            getPosition: (f: Feature) => featureLabelPosition(f),
            getIcon: (f: Feature) => isPowerWind(f.properties) ? "wind" : "power",
            getSize: 30,
            sizeMinPixels: 24,
            sizeMaxPixels: 38,
            iconAtlas: FACILITY_ICON_ATLAS,
            iconMapping: FACILITY_ICON_MAPPING,
            getColor: (f: Feature) =>
              isPowerWind(f.properties) ? [0, 160, 255, 255] as any : [255, 200, 0, 255] as any,
            pickable: true,
          }),
        );
      }

      // Power towers — only rendered when zoomed in past ~5 km (clusterZoom >= 10)
      if (powerTowerFeatures.length > 0 && clusterZoom >= 10) {
        out.push(
          new IconLayer({
            id: "osm-pylon-icons",
            data: powerTowerFeatures,
            getPosition: (f: Feature) => featureLabelPosition(f),
            getIcon: () => "pylon",
            getSize: 20,
            sizeMinPixels: 14,
            sizeMaxPixels: 24,
            iconAtlas: FACILITY_ICON_ATLAS,
            iconMapping: FACILITY_ICON_MAPPING,
            getColor: [255, 160, 0, 240],
            pickable: true,
          }),
        );
      }
    }
    return out;
  }, [
    layers.landuse,
    layers.waterways,
    layers.infrastructure,
    facilityLayers,
    osm,
    clusterZoom,
  ]);

  const aisLayer = useMemo(() => {
    if (!(layers.ais && vessels.length > 0)) return [];
    const trackSegments = vessels.flatMap((vessel) => buildVesselTrackSegments(vessel));
    const projectedSegments = vessels.flatMap((vessel) => buildProjectedVesselSegments(vessel));
    return [
      ...(maritimeLayers.path
        ? [
            new PathLayer({
              id: "ais-track-glow",
              data: trackSegments,
              getPath: (d) => d.path,
              getColor: (d) => withAlpha(VESSEL_MARKER_COLOR, trackGlowAlpha(d.fade)),
              getWidth: 7,
              widthMinPixels: 5,
              pickable: false,
              jointRounded: true,
              capRounded: true,
            }),
            new PathLayer({
              id: "ais-tracks",
              data: trackSegments,
              getPath: (d) => d.path,
              getColor: (d) => withAlpha(VESSEL_MARKER_COLOR, trackAlpha(d.fade)),
              getWidth: 2,
              widthMinPixels: 2,
              pickable: false,
              jointRounded: true,
              capRounded: true,
            }),
          ]
        : []),
      ...(maritimeLayers.trajectory
        ? [
            new PathLayer({
              id: "ais-projected-trajectory-glow",
              data: projectedSegments,
              getPath: (d) => d.path,
              getColor: (d) => withAlpha(VESSEL_MARKER_COLOR, projectedTrackGlowAlpha(d.fade)),
              getWidth: 7,
              widthMinPixels: 5,
              pickable: false,
              jointRounded: true,
              capRounded: true,
            }),
            new PathLayer({
              id: "ais-projected-trajectory",
              data: projectedSegments,
              getPath: (d) => d.path,
              getColor: (d) => withAlpha(VESSEL_MARKER_COLOR, projectedTrackAlpha(d.fade)),
              getWidth: 2,
              widthMinPixels: 2,
              pickable: false,
              jointRounded: true,
              capRounded: true,
            }),
          ]
        : []),
      new IconLayer({
        id: "ais-vessel-icons",
        data: vessels,
        getPosition: (v) => v.position.geometry.coordinates as [number, number],
        getIcon: () => "ship",
        getColor: (v) => vesselIconColor(v.shipType),
        getSize: 28,
        sizeMinPixels: 24,
        sizeMaxPixels: 34,
        getAngle: (v) => vesselMarkerAngle(v),
        iconAtlas: SHIP_ICON_ATLAS,
        iconMapping: {
          ship: { x: 0, y: 0, width: 64, height: 64, mask: true },
        },
        pickable: true,
      }),
    ];
  }, [layers.ais, maritimeLayers.path, maritimeLayers.trajectory, vessels]);

  const flightLayers = useMemo(() => {
    if (!layers.flights || !flights.length) return [];
    // Track paths for flights that have history
    const flightsWithTrack = flights.filter((f) => f.track && f.track.length > 1);
    return [
      ...(flightsWithTrack.length > 0
        ? [
            new PathLayer({
              id: "flight-tracks",
              data: flightsWithTrack,
              getPath: (f) => f.track!.map((p: { lon: number; lat: number }) => [p.lon, p.lat] as [number, number]),
              getColor: [0, 180, 255, 100],
              getWidth: 2,
              widthMinPixels: 1,
              pickable: false,
              jointRounded: true,
              capRounded: true,
            }),
          ]
        : []),
      new IconLayer({
        id: "flight-icons",
        data: flights,
        getPosition: (f) => [f.lon, f.lat] as [number, number],
        getIcon: () => "aircraft",
        getColor: (f) => f.onGround ? [150, 150, 150, 200] as [number, number, number, number] : [0, 180, 255, 255] as [number, number, number, number],
        getSize: 24,
        sizeMinPixels: 18,
        sizeMaxPixels: 32,
        getAngle: (f) => -(f.trueTrack ?? 0),
        iconAtlas: AIRCRAFT_ICON_ATLAS,
        iconMapping: {
          aircraft: { x: 0, y: 0, width: 64, height: 64, mask: true },
        },
        pickable: true,
      }),
    ];
  }, [layers.flights, flights]);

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
        getFillColor: (d) => withAlpha(satelliteMarkerColor(d.satName), 45),
        getRadius: satelliteHaloSize(mapZoom),
        radiusUnits: "pixels",
        radiusMinPixels: satelliteHaloSize(mapZoom),
        radiusMaxPixels: satelliteHaloSize(mapZoom),
        pickable: false,
      }),
      new IconLayer({
        id: "satellite-current-pos",
        data: currentPositions,
        getPosition: (d) => [d.lon, d.lat] as [number, number],
        getColor: (d) => satelliteMarkerColor(d.satName),
        getIcon: () => "satellite",
        getSize: satelliteIconSize(mapZoom),
        sizeUnits: "pixels",
        sizeMinPixels: satelliteIconSize(mapZoom),
        sizeMaxPixels: satelliteIconSize(mapZoom),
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
  }, [layers.satellites, satelliteLayers.path, satelliteLayers.trajectory, satellite, mapZoom]);

  const roadNetworkLayersMemo = useMemo(() => {
    if (!layers.roadNetwork) return [];
    const out: any[] = [];

    // Road segments
    if (roadNetworkLayers.roads && digiroad?.segments?.length) {
      out.push(
        new PathLayer({
          id: "roadnet-roads",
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

    // Bridges
    if (roadNetworkLayers.bridges && digiroad?.bridges?.length) {
      out.push(
        new ScatterplotLayer({
          id: "roadnet-bridges",
          data: digiroad.bridges,
          getPosition: (d: DigiroadBridge) => [d.lon, d.lat] as [number, number],
          getFillColor: (d: DigiroadBridge) =>
            d.loadCapacity != null && d.loadCapacity < 60
              ? [255, 100, 60, 220]
              : [255, 184, 74, 220],
          getRadius: 8,
          radiusMinPixels: 4,
          radiusMaxPixels: 12,
          pickable: true,
          stroked: true,
          getLineColor: [255, 255, 255, 200],
          getLineWidth: 2,
          lineWidthMinPixels: 1,
        }),
        new IconLayer({
          id: "roadnet-bridge-icons",
          data: digiroad.bridges,
          getPosition: (d: DigiroadBridge) => [d.lon, d.lat] as [number, number],
          getIcon: () => "bridge",
          getSize: 24,
          sizeMinPixels: 18,
          sizeMaxPixels: 30,
          iconAtlas: FACILITY_ICON_ATLAS,
          iconMapping: FACILITY_ICON_MAPPING,
          getColor: (d: DigiroadBridge) =>
            d.loadCapacity != null && d.loadCapacity < 60
              ? [255, 100, 60] : [255, 184, 74],
          pickable: true,
        }),
      );
    }

    // Tunnels
    if (roadNetworkLayers.tunnels && digiroad?.tunnels?.length) {
      out.push(
        new PathLayer({
          id: "roadnet-tunnels",
          data: digiroad.tunnels,
          getPath: (d: DigiroadTunnel) => d.geometry as [number, number][],
          getColor: [140, 100, 180, 200],
          getWidth: 4,
          widthMinPixels: 2,
          getDashArray: [8, 4],
          dashJustified: true,
          pickable: true,
          jointRounded: true,
          capRounded: true,
          extensions: [new PathStyleExtension({ dash: true })],
        } as any),
        new IconLayer({
          id: "roadnet-tunnel-icons",
          data: digiroad.tunnels,
          getPosition: (d: DigiroadTunnel) => d.center,
          getIcon: () => "tunnel",
          getSize: 24,
          sizeMinPixels: 18,
          sizeMaxPixels: 30,
          iconAtlas: FACILITY_ICON_ATLAS,
          iconMapping: FACILITY_ICON_MAPPING,
          getColor: [140, 100, 180],
          pickable: true,
        }),
      );
    }

    // Railways
    if (roadNetworkLayers.railways) {
      if (digiroad?.railSegments?.length && clusterZoom >= 8) {
        out.push(
          new PathLayer({
            id: "roadnet-rail-lines",
            data: digiroad.railSegments,
            getPath: (d: RailSegment) => d.geometry as [number, number][],
            getColor: [120, 120, 120, 200],
            getWidth: 3,
            widthMinPixels: 1,
            getDashArray: [4, 2],
            dashJustified: true,
            pickable: true,
            jointRounded: true,
            capRounded: true,
            extensions: [new PathStyleExtension({ dash: true })],
          } as any),
        );
      }
      if (digiroad?.railStations?.length) {
        const stationsToShow = clusterZoom >= 10
          ? digiroad.railStations
          : digiroad.railStations.filter((s: RailStation) => !s.isHalt);
        if (stationsToShow.length > 0) {
          out.push(
            new IconLayer({
              id: "roadnet-rail-stations",
              data: stationsToShow,
              getPosition: (d: RailStation) => [d.lon, d.lat] as [number, number],
              getIcon: () => "railStation",
              getSize: (d: RailStation) => d.isHalt ? 18 : 26,
              sizeMinPixels: 14,
              sizeMaxPixels: 30,
              iconAtlas: FACILITY_ICON_ATLAS,
              iconMapping: FACILITY_ICON_MAPPING,
              getColor: (d: RailStation) => d.isHalt ? [120, 120, 120] : [80, 80, 80],
              pickable: true,
            }),
          );
        }
      }
    }

    // Critical road segments (formerly chokepoint edges)
    if (roadNetworkLayers.criticalEdges && chokepoints?.edges?.length) {
      out.push(
        new PathLayer({
          id: "roadnet-critical-edges",
          data: chokepoints.edges,
          getPath: (d: ChokepointEdge) => d.path,
          getColor: (d: ChokepointEdge) => chokepointEdgeColor(d.normalizedScore),
          getWidth: (d: ChokepointEdge) => 4 + d.normalizedScore * 8,
          widthMinPixels: 3,
          pickable: true,
          jointRounded: true,
          capRounded: true,
        }),
      );
    }

    // Critical intersections (formerly chokepoint nodes)
    if (roadNetworkLayers.intersections && chokepoints?.nodes?.length) {
      // Outer glow ring for visibility
      out.push(
        new ScatterplotLayer({
          id: "roadnet-intersections-glow",
          data: chokepoints.nodes,
          getPosition: (d: ChokepointNode) => [d.lon, d.lat] as [number, number],
          getFillColor: (d: ChokepointNode) => {
            const c = chokepointNodeColor(d.normalizedScore);
            return [c[0], c[1], c[2], 80] as [number, number, number, number];
          },
          getRadius: (d: ChokepointNode) => 14 + d.normalizedScore * 20,
          radiusMinPixels: 10,
          radiusMaxPixels: 30,
          pickable: false,
        }),
      );
      out.push(
        new ScatterplotLayer({
          id: "roadnet-intersections",
          data: chokepoints.nodes,
          getPosition: (d: ChokepointNode) => [d.lon, d.lat] as [number, number],
          getFillColor: (d: ChokepointNode) => chokepointNodeColor(d.normalizedScore),
          getRadius: (d: ChokepointNode) => 8 + d.normalizedScore * 16,
          radiusMinPixels: 6,
          radiusMaxPixels: 22,
          pickable: true,
          stroked: true,
          getLineColor: [255, 255, 255, 240],
          getLineWidth: 2,
          lineWidthMinPixels: 1.5,
        }),
      );
    }

    return out;
  }, [layers.roadNetwork, roadNetworkLayers, digiroad, chokepoints, clusterZoom]);

  // ── Supercluster index for cell towers ──────────────────────────
  const towerClusterIndex = useMemo(() => {
    if (!celltowers?.towers.length) return null;
    const index = new Supercluster<{ key: string; radio: RadioType; tower: CellTower }>({
      radius: 60,
      maxZoom: 12,
    });
    const features = celltowers.towers.map((t) => ({
      type: "Feature" as const,
      geometry: { type: "Point" as const, coordinates: [t.lon, t.lat] },
      properties: { key: towerKey(t), radio: t.radio, tower: t },
    }));
    index.load(features);
    return index;
  }, [celltowers]);

  const celltowerLayers = useMemo(() => {
    if (!(layers.celltowers && towerClusterIndex && celltowers?.towers.length)) return [];

    // Get clusters for current zoom
    const raw = towerClusterIndex.getClusters([-180, -90, 180, 90], clusterZoom);

    const clusters: Array<{
      lon: number;
      lat: number;
      count: number;
      clusterId: number;
      dominantRadio: RadioType;
    }> = [];
    const singles: CellTower[] = [];

    for (const f of raw) {
      const [lon, lat] = f.geometry.coordinates;
      const props = f.properties as any;
      if (props.cluster) {
        // Compute dominant radio type from leaves
        const leaves = towerClusterIndex.getLeaves(props.cluster_id, Infinity);
        const radioCount: Partial<Record<RadioType, number>> = {};
        for (const leaf of leaves) {
          const r = (leaf.properties as any).radio as RadioType;
          radioCount[r] = (radioCount[r] ?? 0) + 1;
        }
        let dominantRadio: RadioType = "LTE";
        let maxCount = 0;
        for (const [r, c] of Object.entries(radioCount)) {
          if (c! > maxCount) { maxCount = c!; dominantRadio = r as RadioType; }
        }
        clusters.push({ lon, lat, count: props.point_count, clusterId: props.cluster_id, dominantRadio });
      } else {
        singles.push(props.tower as CellTower);
      }
    }

    const out: any[] = [];

    // Coverage circles — only for selected towers
    const selectedTowers = singles.filter((t) => selectedTowerKeys.has(towerKey(t)));
    if (selectedTowers.length > 0) {
      out.push(
        new ScatterplotLayer({
          id: "celltower-coverage",
          data: selectedTowers,
          getPosition: (d: CellTower) => [d.lon, d.lat] as [number, number],
          getRadius: (d: CellTower) => d.range,
          radiusUnits: "meters" as const,
          filled: true,
          getFillColor: [140, 140, 140, 50],
          stroked: true,
          getLineColor: [255, 165, 0, 120],
          lineWidthMinPixels: 1,
          lineWidthMaxPixels: 2,
          pickable: false,
        }),
      );
    }

    // Cluster circles + count labels
    if (clusters.length > 0) {
      out.push(
        new ScatterplotLayer({
          id: "celltower-clusters",
          data: clusters,
          getPosition: (d) => [d.lon, d.lat] as [number, number],
          getFillColor: (d) => RADIO_CLUSTER_COLOR[d.dominantRadio] ?? [140, 140, 140, 200],
          getRadius: (d) => 14 + Math.sqrt(d.count) * 4,
          radiusMinPixels: 16,
          radiusMaxPixels: 50,
          stroked: true,
          getLineColor: [255, 255, 255, 200],
          getLineWidth: 2,
          lineWidthMinPixels: 1.5,
          pickable: true,
          onClick: ({ object }: any) => {
            if (!object || !mapRef.current) return;
            deckClickedRef.current = true;
            const expZoom = towerClusterIndex.getClusterExpansionZoom(object.clusterId);
            mapRef.current.flyTo({ center: [object.lon, object.lat], zoom: expZoom, essential: true });
          },
        }),
      );
      out.push(
        new TextLayer({
          id: "celltower-cluster-labels",
          data: clusters,
          getPosition: (d) => [d.lon, d.lat] as [number, number],
          getText: (d) => String(d.count),
          getSize: 13,
          getColor: [255, 255, 255, 255],
          fontWeight: "bold",
          getTextAnchor: "middle",
          getAlignmentBaseline: "center",
          pickable: false,
          fontFamily: "system-ui, sans-serif",
        }),
      );
    }

    // Individual tower icons
    if (singles.length > 0) {
      out.push(
        new IconLayer({
          id: "celltower-icons",
          data: singles,
          getPosition: (d: CellTower) => [d.lon, d.lat] as [number, number],
          getIcon: () => "tower",
          getSize: 24,
          sizeMinPixels: 18,
          sizeMaxPixels: 32,
          iconAtlas: CELLTOWER_ICON_ATLAS,
          iconMapping: { tower: { x: 0, y: 0, width: 64, height: 64, mask: true } },
          getColor: (d: CellTower) =>
            selectedTowerKeys.has(towerKey(d))
              ? [255, 165, 0, 255]   // orange when selected
              : [30, 140, 160, 240], // dark teal default
          updateTriggers: { getColor: [selectedTowerKeys] },
          pickable: true,
          onClick: ({ object }: any) => {
            if (object) {
              deckClickedRef.current = true;
              toggleTowerSelection(towerKey(object as CellTower));
            }
          },
        }),
      );
    }

    return out;
  }, [layers.celltowers, celltowers, towerClusterIndex, clusterZoom, selectedTowerKeys, toggleTowerSelection]);

  // Viewshed analysis overlay.
  const viewshedLayers = useMemo(() => {
    if (!viewshed?.cells.length) return [];
    const res = viewshed.gridResolution;
    const { latM, lonM } = viewshedMetresPerDeg(viewshed.observer.lat);
    const dLat = res / latM / 2;
    const dLon = res / lonM / 2;
    return [
      new PolygonLayer({
        id: "viewshed-grid",
        data: viewshed.cells,
        getPolygon: (d: ViewshedCell) => [
          [d.lon - dLon, d.lat - dLat],
          [d.lon + dLon, d.lat - dLat],
          [d.lon + dLon, d.lat + dLat],
          [d.lon - dLon, d.lat + dLat],
        ],
        getFillColor: (d: ViewshedCell) =>
          d.visible ? [76, 175, 80, 80] : [244, 67, 54, 40],
        getLineColor: [0, 0, 0, 0],
        filled: true,
        stroked: false,
        pickable: false,
      }),
      // Observer marker
      new ScatterplotLayer({
        id: "viewshed-observer",
        data: [viewshed.observer],
        getPosition: (d: { lon: number; lat: number }) => [d.lon, d.lat] as [number, number],
        getFillColor: [255, 255, 0, 220],
        getRadius: 10,
        radiusMinPixels: 6,
        radiusMaxPixels: 14,
        stroked: true,
        getLineColor: [0, 0, 0, 200],
        lineWidthMinPixels: 2,
        pickable: false,
      }),
    ];
  }, [viewshed]);

  // Military units layer — rendered on top of everything else.
  const unitLayers = useMemo(() => {
    if (!unitsVisible || units.length === 0) return [];
    return [
      new IconLayer({
        id: "military-units",
        data: units,
        getPosition: (d: MilitaryUnit) => [d.lon, d.lat] as [number, number],
        getIcon: (d: MilitaryUnit) => ({
          url: milSymbolDataUrl(d.sidc),
          width: 64,
          height: 64,
          anchorX: 32,
          anchorY: 32,
        }),
        getSize: 50,
        sizeMinPixels: 30,
        sizeMaxPixels: 72,
        pickable: true,
        onClick: ({ object }: any) => {
          if (object) deckClickedRef.current = true;
        },
      }),
    ];
  }, [units, unitsVisible]);

  useEffect(() => {
    if (!scenarioPlayback) return;
    const startedAt = performance.now();
    let frame = 0;
    const tick = (now: number) => {
      setPlaybackNow(((now - startedAt) / 1000) % scenarioPlayback.durationSeconds);
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [scenarioPlayback]);

  const scenarioLayers = useMemo(() => {
    if (!scenarioPlayback) return [];
    const bbox = useStore.getState().activeBbox ?? REGION_PRESETS[region].bbox;
    const entities = scenarioPlayback.entities
      .filter((entity) => entity.kind !== "civilian")
      .map((entity) => ({
      entity,
      path: scenarioEntityPath(entity, bbox),
      position: scenarioEntityPosition(entity, bbox, playbackNow / scenarioPlayback.durationSeconds),
      }));
    const coordinationPoints = scenarioCoordinationPoints(entities);
    return [
      new PathLayer({
        id: "scenario-routes",
        data: entities,
        getPath: (d) => d.path,
        getColor: (d) => scenarioPathColor(d.entity, 245),
        getWidth: 6,
        widthMinPixels: 4,
        pickable: false,
        jointRounded: true,
        capRounded: true,
      }),
      new IconLayer({
        id: "scenario-entity-icons",
        data: entities,
        getPosition: (d) => d.position,
        getIcon: (d) => scenarioIconName(d.entity),
        getColor: (d) => scenarioIconColor(d.entity, 255),
        getSize: 34,
        sizeMinPixels: 30,
        sizeMaxPixels: 40,
        iconAtlas: SCENARIO_ICON_ATLAS,
        iconMapping: SCENARIO_ICON_MAPPING,
        pickable: false,
      }),
      new IconLayer({
        id: "scenario-coordination-icons",
        data: coordinationPoints,
        getPosition: (d) => d.position,
        getIcon: () => "unit",
        getColor: (d) => d.type === "start" ? [38, 214, 120, 255] : [255, 120, 64, 255],
        getSize: 28,
        sizeMinPixels: 24,
        sizeMaxPixels: 32,
        iconAtlas: SCENARIO_ICON_ATLAS,
        iconMapping: SCENARIO_ICON_MAPPING,
        pickable: false,
      }),
      new TextLayer({
        id: "scenario-coordination-labels",
        data: coordinationPoints,
        getPosition: (d) => d.position,
        getText: (d) => d.type === "start" ? "Start coordination" : "Goal coordination",
        getColor: [255, 255, 255, 255],
        getSize: 12,
        sizeMinPixels: 11,
        sizeMaxPixels: 13,
        getPixelOffset: [18, -18],
        getTextAnchor: "start",
        getAlignmentBaseline: "center",
        background: true,
        getBackgroundColor: [8, 12, 22, 242],
        backgroundPadding: [5, 3],
        pickable: false,
      }),
      new TextLayer({
        id: "scenario-labels",
        data: entities,
        getPosition: (d) => d.position,
        getText: (d) => `${d.entity.label} - ${d.entity.status}`,
        getColor: [255, 255, 255, 255],
        getSize: 13,
        sizeMinPixels: 12,
        sizeMaxPixels: 14,
        getPixelOffset: [18, 0],
        getTextAnchor: "start",
        getAlignmentBaseline: "center",
        background: true,
        getBackgroundColor: [8, 12, 22, 242],
        backgroundPadding: [5, 3],
        pickable: false,
      }),
    ];
  }, [playbackNow, region, scenarioPlayback]);

  // Push all memoised layers to the overlay in render order.
  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;
    overlay.setProps({
      layers: [...viewshedLayers, ...mcooLayer, ...popLayer, ...osmLayers, ...roadNetworkLayersMemo, ...celltowerLayers, ...aisLayer, ...flightLayers, ...satLayers, ...unitLayers, ...scenarioLayers],
    });
  }, [viewshedLayers, mcooLayer, popLayer, osmLayers, roadNetworkLayersMemo, celltowerLayers, aisLayer, flightLayers, satLayers, unitLayers, scenarioLayers]);

  return (
    <div
      ref={containerRef}
      className={`map-container${unitPlacementPending ? " placement-mode" : ""}`}
      style={{ width: "100%", height: "100%", position: "relative" }}
    />
  );
}

// --- Viewshed helper ---
function viewshedMetresPerDeg(lat: number): { latM: number; lonM: number } {
  const latRad = (lat * Math.PI) / 180;
  return { latM: 111_132, lonM: 111_132 * Math.cos(latRad) };
}

function normalizedPointToLngLat(x: number, y: number, bbox: BBox): [number, number] {
  return [
    bbox[0] + (bbox[2] - bbox[0]) * x,
    bbox[1] + (bbox[3] - bbox[1]) * (1 - y),
  ];
}

function scenarioEntityPosition(entity: ScenarioEntity, bbox: BBox, progress: number): [number, number] {
  const path = scenarioEntityPath(entity, bbox);
  if (path.length === 1) return path[0];
  if (entity.status === "holding") return path[0];
  const clamped = entity.status === "delayed" ? Math.min(progress * 0.55, 1) : Math.min(progress, 1);
  const scaled = clamped * (path.length - 1);
  const index = Math.min(Math.floor(scaled), path.length - 2);
  const local = scaled - index;
  return [
    path[index][0] + (path[index + 1][0] - path[index][0]) * local,
    path[index][1] + (path[index + 1][1] - path[index][1]) * local,
  ];
}

function scenarioEntityPath(entity: ScenarioEntity, bbox: BBox): [number, number][] {
  const normalizedPath = entity.path.map((point) => normalizedPointToLngLat(point.x, point.y, bbox));
  const start = entity.startPosition
    ? [entity.startPosition.lon, entity.startPosition.lat] as [number, number]
    : normalizedPath[0];
  const goal = entity.goalPosition
    ? [entity.goalPosition.lon, entity.goalPosition.lat] as [number, number]
    : normalizedPath[normalizedPath.length - 1];
  const middle = normalizedPath.slice(1, -1);
  return [start, ...middle, goal].filter((point): point is [number, number] => point != null);
}

function scenarioIconName(entity: ScenarioEntity): keyof typeof SCENARIO_ICON_MAPPING {
  const label = entity.label.toLowerCase();
  if (/(ship|boat|vessel|ferry)/.test(label)) return "ship";
  if (/(aircraft|airplane|plane|helicopter|airlift)/.test(label)) return "aircraft";
  if (/(truck|vehicle|convoy|bus)/.test(label)) return "vehicle";
  if (entity.kind === "civilian") return "civilian";
  return "unit";
}

function scenarioCoordinationPoints(
  entities: Array<{ path: [number, number][] }>,
): Array<{ id: string; type: "start" | "goal"; position: [number, number] }> {
  const points = new Map<string, { id: string; type: "start" | "goal"; position: [number, number] }>();
  for (const entity of entities) {
    const start = entity.path[0];
    const goal = entity.path[entity.path.length - 1];
    if (start) {
      const key = `start-${start[0].toFixed(5)}-${start[1].toFixed(5)}`;
      points.set(key, { id: key, type: "start", position: start });
    }
    if (goal) {
      const key = `goal-${goal[0].toFixed(5)}-${goal[1].toFixed(5)}`;
      points.set(key, { id: key, type: "goal", position: goal });
    }
  }
  return [...points.values()];
}

function scenarioIconColor(entity: ScenarioEntity, alpha: number): [number, number, number, number] {
  const icon = scenarioIconName(entity);
  if (icon === "ship") return [180, 92, 255, alpha];
  if (icon === "aircraft") return [24, 72, 170, alpha];
  if (icon === "civilian") return [0, 0, 0, alpha];
  if (entity.kind === "support") return [32, 232, 190, alpha];
  return [66, 180, 255, alpha];
}

function scenarioPathColor(entity: ScenarioEntity, alpha: number): [number, number, number, number] {
  const icon = scenarioIconName(entity);
  if (icon === "ship") return [180, 92, 255, alpha];
  if (icon === "aircraft") return [66, 180, 255, alpha];
  if (icon === "civilian") return [66, 180, 255, alpha];
  if (entity.kind === "support") return [32, 232, 190, alpha];
  return [66, 180, 255, alpha];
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

function featureLabelPosition(feature: Feature): [number, number] {
  const geometry = feature.geometry;
  if (geometry.type === "Point") {
    return geometry.coordinates as [number, number];
  }
  if (geometry.type === "LineString" && geometry.coordinates.length > 0) {
    return geometry.coordinates[Math.floor(geometry.coordinates.length / 2)] as [number, number];
  }
  return [0, 0];
}

function infrastructureEmoji(properties: Record<string, any> | null): string {
  if (properties?.amenity === "hospital" || properties?.amenity === "clinic") return "🏥";
  if (properties?.amenity === "fuel") return "⛽";
  if (properties?.amenity === "police") return "🚓";
  if (properties?.amenity === "fire_station") return "🚒";
  if (properties?.power) return "⚡";
  if (properties?.aeroway === "aerodrome") return "✈️";
  if (properties?.man_made === "tower" || properties?.man_made === "mast") return "🗼";
  if (properties?.man_made === "communications_tower") return "📡";
  return "📍";
}

function infraIconName(properties: Record<string, any> | null): string {
  if (properties?.amenity === "hospital" || properties?.amenity === "clinic") return "hospital";
  if (properties?.amenity === "fuel") return "fuel";
  if (properties?.amenity === "police") return "police";
  if (properties?.amenity === "fire_station") return "fire";
  if (properties?.aeroway === "aerodrome") return "airport";
  if (properties?.man_made === "communications_tower") return "comms";
  if (properties?.amenity === "drinking_water" || properties?.man_made === "water_tower" || properties?.man_made === "water_works" || properties?.man_made === "reservoir_covered") return "water";
  if (properties?.military) return "military";
  return "facility";
}

function vesselIconColor(shipType?: number): [number, number, number, number] {
  void shipType;
  return VESSEL_MARKER_COLOR;
}

function mapTooltip({ object, layer }: any) {
  if (!object || !layer?.id) return null;

  if (layer.id === "osm-landuse") {
    return htmlTooltip(buildLanduseTooltipHtml(object.properties ?? {}));
  }
  if (layer.id === "osm-waterways") {
    return htmlTooltip(buildWaterwayTooltipHtml(object.properties ?? {}));
  }
  if (layer.id === "osm-infra" || layer.id === "osm-infra-icons") {
    return tooltip(buildFacilityTooltip(object.properties ?? {}));
  }
  if (layer.id === "osm-power" || layer.id === "osm-power-icons" || layer.id === "osm-pylon-icons") {
    return tooltip(buildPowerPlantTooltip(object.properties ?? {}));
  }
  if (layer.id === "roadnet-roads") {
    return htmlTooltip(buildRoadSegmentTooltipHtml(object as DigiroadSegment));
  }
  if (layer.id === "digiroad-bridges" || layer.id === "digiroad-bridge-icons"
    || layer.id === "roadnet-bridges" || layer.id === "roadnet-bridge-icons") {
    return htmlTooltip(buildDetailedBridgeTooltipHtml(object as DigiroadBridge));
  }
  if (layer.id === "roadnet-tunnels" || layer.id === "roadnet-tunnel-icons") {
    return htmlTooltip(buildTunnelTooltipHtml(object as DigiroadTunnel));
  }
  if (layer.id === "roadnet-rail-stations") {
    return htmlTooltip(buildRailStationTooltipHtml(object as RailStation));
  }
  if (layer.id === "roadnet-rail-lines") {
    return htmlTooltip(buildRailLineTooltipHtml(object as RailSegment));
  }
  if (layer.id === "roadnet-intersections") {
    return htmlTooltip(buildIntersectionTooltipHtml(object as ChokepointNode));
  }
  if (layer.id === "roadnet-critical-edges") {
    return htmlTooltip(buildCriticalEdgeTooltipHtml(object as ChokepointEdge));
  }
  if (layer.id === "ais-vessels" || layer.id === "ais-vessel-icons") {
    return tooltip(buildVesselTooltip(object));
  }
  if (layer.id === "flight-icons") {
    const f = object as FlightState;
    const lines = [
      f.callsign ? `✈ ${f.callsign}` : `✈ ${f.icao24}`,
      `Origin: ${f.originCountry}`,
      f.baroAltitude != null ? `Alt: ${Math.round(f.baroAltitude)} m` : "",
      f.velocity != null ? `Speed: ${Math.round(f.velocity)} m/s` : "",
      f.onGround ? "🔴 On ground" : "🟢 Airborne",
      f.squawk ? `Squawk: ${f.squawk}` : "",
    ].filter(Boolean);
    return tooltip(lines.join("\n"));
  }
  return null;
}

function tooltip(text: string) {
  return {
    text,
    style: {
      whiteSpace: "pre-line",
    },
  };
}

function htmlTooltip(html: string) {
  return { html, style: {} };
}

function ttRow(label: string, value: string | number | undefined, unit?: string): string {
  if (value == null) return "";
  return `<div><b>${label}:</b> ${value}${unit ? ` ${unit}` : ""}</div>`;
}

function buildDetailedBridgeTooltipHtml(bridge: DigiroadBridge): string {
  const name = bridge.name ?? "Unnamed bridge";
  const rows: string[] = [];
  if (bridge.loadCapacity != null) rows.push(ttRow("Weight limit", bridge.loadCapacity, "t"));
  if (bridge.heightLimit != null) rows.push(ttRow("Height limit", bridge.heightLimit, "m"));
  if (bridge.maxAxleLoad != null) rows.push(ttRow("Axle load", bridge.maxAxleLoad, "t"));
  if (bridge.width != null) rows.push(ttRow("Width", bridge.width, "m"));
  if (bridge.length != null) rows.push(ttRow("Length", bridge.length, "m"));
  if (bridge.material) rows.push(ttRow("Material", bridge.material));
  if (bridge.structure) rows.push(ttRow("Structure", bridge.structure));
  if (bridge.lanes != null) rows.push(ttRow("Lanes", bridge.lanes));
  if (bridge.surface) rows.push(ttRow("Surface", bridge.surface));
  if (bridge.condition) rows.push(ttRow("Condition", bridge.condition));
  if (bridge.operator) rows.push(ttRow("Operator", bridge.operator));
  if (bridge.ref) rows.push(ttRow("Ref", bridge.ref));

  // Heavy vehicle assessment
  const hvAssess = bridgeHeavyVehicleAssessment(bridge);
  rows.push(`<div style="margin-top:4px;padding:3px 6px;border-radius:4px;font-size:11px;font-weight:600;background:${hvAssess.bg};color:${hvAssess.fg}">${hvAssess.icon} ${hvAssess.label}</div>`);

  if (rows.length === 1) rows.unshift(`<div style="color:#93a4c1">No restriction data available</div>`);
  const src = bridge.id.startsWith("mml/") ? "MML (Maanmittauslaitos)" : bridge.id.startsWith("restriction/") ? "OSM (restriction)" : "OpenStreetMap";
  return `<div class="deck-tooltip-content">
    <div class="deck-tooltip-title">🌉 ${name}</div>
    ${rows.join("")}
    <div style="color:#93a4c1;font-size:10px;margin-top:4px">Source: ${src}</div>
  </div>`;
}

function bridgeHeavyVehicleAssessment(b: DigiroadBridge): { label: string; icon: string; bg: string; fg: string } {
  if (b.loadCapacity != null) {
    if (b.loadCapacity < 20) return { label: `Restricted — ${b.loadCapacity}t (light vehicles only)`, icon: "🚫", bg: "rgba(255,80,60,0.25)", fg: "#ff6b6b" };
    if (b.loadCapacity < 40) return { label: `Limited — ${b.loadCapacity}t (no heavy armor)`, icon: "⚠️", bg: "rgba(240,192,64,0.25)", fg: "#f0c040" };
    if (b.loadCapacity < 60) return { label: `Caution — ${b.loadCapacity}t (MLC check needed)`, icon: "⚠️", bg: "rgba(240,192,64,0.2)", fg: "#f0c040" };
    return { label: `Passable — ${b.loadCapacity}t (heavy vehicles OK)`, icon: "✅", bg: "rgba(76,175,80,0.2)", fg: "#4caf50" };
  }
  return { label: "Weight limit unknown — verify before crossing", icon: "❓", bg: "rgba(147,164,193,0.15)", fg: "#93a4c1" };
}

function buildRoadSegmentTooltipHtml(seg: DigiroadSegment): string {
  const rows: string[] = [];
  rows.push(ttRow("Road class", seg.roadClassDesc));
  if (seg.speedLimit != null) rows.push(ttRow("Speed limit", seg.speedLimit, "km/h"));
  if (seg.surfaceType) rows.push(ttRow("Surface", seg.surfaceType));

  // Vehicle suitability based on road class
  const suit = roadVehicleSuitability(seg.roadClass);
  rows.push(`<div style="margin-top:4px;padding:3px 6px;border-radius:4px;font-size:11px;background:${suit.bg};color:${suit.fg}">${suit.text}</div>`);

  return `<div class="deck-tooltip-content">
    <div class="deck-tooltip-title">🛣️ ${seg.roadClassDesc}</div>
    ${rows.join("")}
  </div>`;
}

function roadVehicleSuitability(roadClass: number): { text: string; bg: string; fg: string } {
  switch (roadClass) {
    case 1: return { text: "✅ All vehicles — motorway, heavy transport route", bg: "rgba(76,175,80,0.2)", fg: "#4caf50" };
    case 2: return { text: "✅ All vehicles — trunk road, main supply route", bg: "rgba(76,175,80,0.2)", fg: "#4caf50" };
    case 3: return { text: "✅ Heavy vehicles OK — regional main road", bg: "rgba(76,175,80,0.15)", fg: "#4caf50" };
    case 4: return { text: "⚠️ Wide loads caution — regional road", bg: "rgba(240,192,64,0.2)", fg: "#f0c040" };
    case 5: return { text: "⚠️ Limited capacity — connecting road", bg: "rgba(240,192,64,0.2)", fg: "#f0c040" };
    case 6: return { text: "⚠️ Urban street — weight/size restrictions possible", bg: "rgba(240,192,64,0.15)", fg: "#f0c040" };
    case 7: return { text: "🚫 Private road — permit required, may not support heavy vehicles", bg: "rgba(255,80,60,0.2)", fg: "#ff6b6b" };
    default: return { text: "🚫 Forest/path — not suitable for heavy or wide vehicles", bg: "rgba(255,80,60,0.2)", fg: "#ff6b6b" };
  }
}

function buildTunnelTooltipHtml(tunnel: DigiroadTunnel): string {
  const name = tunnel.name ?? "Unnamed tunnel";
  const rows: string[] = [];
  if (tunnel.heightLimit != null) rows.push(ttRow("Height limit", tunnel.heightLimit, "m"));
  if (tunnel.widthLimit != null) rows.push(ttRow("Width limit", tunnel.widthLimit, "m"));
  if (tunnel.weightLimit != null) rows.push(ttRow("Weight limit", tunnel.weightLimit, "t"));
  if (tunnel.length != null) rows.push(ttRow("Length", tunnel.length, "m"));
  if (tunnel.lanes != null) rows.push(ttRow("Lanes", tunnel.lanes));
  if (tunnel.surface) rows.push(ttRow("Surface", tunnel.surface));

  // Vehicle restriction assessment
  const restrictions: string[] = [];
  if (tunnel.heightLimit != null && tunnel.heightLimit < 4.5) restrictions.push(`Height ≤${tunnel.heightLimit}m`);
  if (tunnel.widthLimit != null && tunnel.widthLimit < 4.0) restrictions.push(`Width ≤${tunnel.widthLimit}m`);
  if (tunnel.weightLimit != null && tunnel.weightLimit < 60) restrictions.push(`Weight ≤${tunnel.weightLimit}t`);
  if (restrictions.length > 0) {
    rows.push(`<div style="margin-top:4px;padding:3px 6px;border-radius:4px;font-size:11px;background:rgba(240,192,64,0.2);color:#f0c040">⚠️ Restricted: ${restrictions.join(", ")}</div>`);
  } else if (tunnel.heightLimit == null && tunnel.widthLimit == null && tunnel.weightLimit == null) {
    rows.push(`<div style="margin-top:4px;padding:3px 6px;border-radius:4px;font-size:11px;background:rgba(147,164,193,0.15);color:#93a4c1">❓ Restrictions unknown — verify before transit</div>`);
  }

  if (rows.length === 0) rows.push(`<div style="color:#93a4c1">No restriction data available</div>`);
  return `<div class="deck-tooltip-content">
    <div class="deck-tooltip-title">🚇 ${name}</div>
    ${rows.join("")}
    <div style="color:#93a4c1;font-size:10px;margin-top:4px">Source: OpenStreetMap</div>
  </div>`;
}

function buildRailStationTooltipHtml(station: RailStation): string {
  const name = station.name ?? (station.isHalt ? "Railway halt" : "Railway station");
  const rows: string[] = [];
  rows.push(ttRow("Type", station.isHalt ? "Halt" : "Station"));
  if (station.operator) rows.push(ttRow("Operator", station.operator));
  if (station.platforms != null) rows.push(ttRow("Platforms", station.platforms));
  if (station.usage) rows.push(ttRow("Usage", station.usage));
  return `<div class="deck-tooltip-content">
    <div class="deck-tooltip-title">🚂 ${name}</div>
    ${rows.join("")}
    <div style="color:#93a4c1;font-size:10px;margin-top:4px">Source: OpenStreetMap</div>
  </div>`;
}

function buildRailLineTooltipHtml(seg: RailSegment): string {
  const name = seg.name ?? "Railway line";
  const rows: string[] = [];
  if (seg.usage) rows.push(ttRow("Usage", seg.usage));
  if (seg.electrified) rows.push(ttRow("Electrified", seg.electrified));
  if (seg.gauge != null) rows.push(ttRow("Gauge", seg.gauge, "mm"));
  if (seg.maxSpeed != null) rows.push(ttRow("Max speed", seg.maxSpeed, "km/h"));
  if (seg.operator) rows.push(ttRow("Operator", seg.operator));
  if (seg.isBridge) rows.push(`<div><b>Railway bridge</b></div>`);
  if (seg.isTunnel) rows.push(`<div><b>Railway tunnel</b></div>`);
  return `<div class="deck-tooltip-content">
    <div class="deck-tooltip-title">🛤️ ${name}</div>
    ${rows.join("")}
    <div style="color:#93a4c1;font-size:10px;margin-top:4px">Source: OpenStreetMap</div>
  </div>`;
}

function buildIntersectionTooltipHtml(node: ChokepointNode): string {
  const roads = node.roadNames.length > 0 ? node.roadNames.join(", ") : "Unnamed roads";
  const critPct = (node.normalizedScore * 100).toFixed(0);
  const critColor = node.normalizedScore > 0.7 ? "#ff6b6b" : node.normalizedScore > 0.4 ? "#f0c040" : "#ffb84a";
  return `<div class="deck-tooltip-content">
    <div class="deck-tooltip-title">🔀 Critical Intersection</div>
    <div><b>Roads:</b> ${roads}</div>
    <div><b>Connected:</b> ${node.connectedRoads} roads</div>
    <div style="margin-top:4px;padding:3px 6px;border-radius:4px;font-weight:600;font-size:12px;background:rgba(255,100,60,0.2);color:${critColor}">Criticality: ${critPct}%</div>
    <div style="color:#93a4c1;font-size:10px;margin-top:4px">Disruption here would force rerouting of ${critPct}% of shortest paths through this area</div>
  </div>`;
}

function buildCriticalEdgeTooltipHtml(edge: ChokepointEdge): string {
  const name = edge.roadName ?? "Unnamed road";
  const critPct = (edge.normalizedScore * 100).toFixed(0);
  const critColor = edge.normalizedScore > 0.7 ? "#ff6b6b" : edge.normalizedScore > 0.4 ? "#f0c040" : "#ffb84a";
  return `<div class="deck-tooltip-content">
    <div class="deck-tooltip-title">⚠️ Critical Road Segment</div>
    <div><b>Road:</b> ${name}</div>
    ${edge.roadClass ? `<div><b>Class:</b> ${edge.roadClass}</div>` : ""}
    <div style="margin-top:4px;padding:3px 6px;border-radius:4px;font-weight:600;font-size:12px;background:rgba(255,100,60,0.2);color:${critColor}">Criticality: ${critPct}%</div>
    <div style="color:#93a4c1;font-size:10px;margin-top:4px">Key route segment — loss would degrade network connectivity</div>
  </div>`;
}

function buildFacilityTooltip(properties: Record<string, any>): string {
  const type = facilityType(properties);
  const lines = [
    properties.name ?? properties["name:fi"] ?? type,
    `Type: ${type}`,
  ];
  if (properties.operator) lines.push(`Operator: ${properties.operator}`);
  // Hospital / clinic details
  if (properties.amenity === "hospital" || properties.amenity === "clinic") {
    if (properties.beds) lines.push(`Beds: ${properties.beds}`);
    if (properties.emergency) lines.push(`Emergency: ${properties.emergency}`);
    if (properties.healthcare) lines.push(`Healthcare: ${properties.healthcare}`);
    if (properties["healthcare:speciality"]) lines.push(`Speciality: ${properties["healthcare:speciality"]}`);
  }
  // Fuel station details
  if (properties.amenity === "fuel") {
    if (properties.brand) lines.push(`Brand: ${properties.brand}`);
    if (properties.fuel) lines.push(`Fuel types: ${properties.fuel}`);
    if (properties.opening_hours) lines.push(`Hours: ${properties.opening_hours}`);
  }
  // Police station details
  if (properties.amenity === "police") {
    if (properties.police) lines.push(`Type: ${properties.police}`);
  }
  // Fire station details
  if (properties.amenity === "fire_station") {
    if (properties.fire_station_type) lines.push(`Station type: ${properties.fire_station_type}`);
  }
  // Aerodrome details
  if (properties.aeroway === "aerodrome") {
    if (properties.icao) lines.push(`ICAO: ${properties.icao}`);
    if (properties.iata) lines.push(`IATA: ${properties.iata}`);
    if (properties.aerodrome_type) lines.push(`Aerodrome type: ${properties.aerodrome_type}`);
    if (properties.ele) lines.push(`Elevation: ${properties.ele} m`);
  }
  // Communications tower details
  if (properties.man_made === "communications_tower") {
    if (properties.height) lines.push(`Height: ${properties.height} m`);
    if (properties["tower:type"]) lines.push(`Tower type: ${properties["tower:type"]}`);
    if (properties["communication:mobile_phone"]) lines.push(`Mobile: ${properties["communication:mobile_phone"]}`);
  }
  // General details
  if (properties.phone) lines.push(`Phone: ${properties.phone}`);
  if (properties.website) lines.push(`Web: ${properties.website}`);
  if (properties["addr:street"]) {
    const addr = [properties["addr:street"], properties["addr:housenumber"], properties["addr:city"]].filter(Boolean).join(" ");
    lines.push(`Address: ${addr}`);
  }
  lines.push("Source: OpenStreetMap");
  return lines.join("\n");
}

function buildPowerPlantTooltip(properties: Record<string, any>): string {
  const isWind = isPowerWind(properties);
  const powerType = properties.power === "generator" ? "Generator"
    : properties.power === "substation" ? "Substation"
    : properties.power === "tower" ? "Power Tower"
    : "Power Plant";
  const energySrc = properties["plant:source"] ?? properties["generator:source"] ?? undefined;
  const lines = [
    properties.name ?? properties["name:fi"] ?? powerType,
    `Type: ${powerType}`,
  ];
  if (energySrc) lines.push(`Energy source: ${energySrc}`);
  if (isWind) lines.push("Category: Wind power");
  if (properties["plant:output:electricity"]) lines.push(`Output: ${properties["plant:output:electricity"]}`);
  if (properties["generator:output:electricity"]) lines.push(`Generator output: ${properties["generator:output:electricity"]}`);
  if (properties.voltage) lines.push(`Voltage: ${properties.voltage} V`);
  if (properties.frequency) lines.push(`Frequency: ${properties.frequency} Hz`);
  if (properties.operator) lines.push(`Operator: ${properties.operator}`);
  if (properties.start_date) lines.push(`Built: ${properties.start_date}`);
  if (properties["addr:street"]) {
    const addr = [properties["addr:street"], properties["addr:housenumber"], properties["addr:city"]].filter(Boolean).join(" ");
    lines.push(`Address: ${addr}`);
  }
  lines.push("Source: OpenStreetMap");
  return lines.join("\n");
}

function isPowerWind(properties: Record<string, any> | null): boolean {
  if (!properties) return false;
  const src = (properties["plant:source"] ?? properties["generator:source"] ?? "").toLowerCase();
  return src.includes("wind");
}

function buildVesselTooltip(vessel: { shipName?: string; mmsi: number; shipType?: number; destination?: string; speedKnots?: number; courseDeg?: number }): string {
  const lines = [vessel.shipName || `Vessel ${vessel.mmsi}`, `MMSI: ${vessel.mmsi}`];
  if (vessel.shipType != null) lines.push(`Ship type: ${vessel.shipType}`);
  lines.push(`Destination: ${vessel.destination ?? "Unknown"}`);
  if (vessel.speedKnots != null) lines.push(`Speed: ${vessel.speedKnots.toFixed(1)} kn`);
  if (vessel.courseDeg != null) lines.push(`Course: ${vessel.courseDeg.toFixed(0)}°`);
  return lines.join("\n");
}

function facilityType(properties: Record<string, any>): string {
  if (properties.amenity === "hospital") return "Hospital";
  if (properties.amenity === "clinic") return "Clinic";
  if (properties.amenity === "fuel") return "Fuel Station";
  if (properties.amenity === "police") return "Police Station";
  if (properties.amenity === "fire_station") return "Fire Station";
  if (properties.aeroway === "aerodrome") return "Airport / Aerodrome";
  if (properties.man_made === "communications_tower") return "Communications Tower";
  if (properties.amenity === "drinking_water") return "Drinking Water";
  if (properties.man_made === "water_tower") return "Water Tower";
  if (properties.man_made === "water_works") return "Water Works";
  if (properties.man_made === "reservoir_covered") return "Reservoir";
  if (properties.military) return `Military: ${properties.military.replace(/_/g, " ")}`;
  return properties.amenity ?? properties.aeroway ?? properties.man_made ?? "Facility";
}

function infraColor(p: any): [number, number, number, number] {
  if (p?.amenity === "hospital" || p?.amenity === "clinic") return [255, 90, 90, 230];
  if (p?.amenity === "fuel") return [139, 90, 43, 240];
  if (p?.amenity === "police") return [40, 100, 200, 240];
  if (p?.amenity === "fire_station") return [255, 100, 30, 240];
  if (p?.amenity === "drinking_water" || p?.man_made === "water_tower" || p?.man_made === "water_works" || p?.man_made === "reservoir_covered") return [60, 160, 255, 230];
  if (p?.military) return [255, 80, 80, 230];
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
  if (p?.landuse === "farmland" || p?.landuse === "meadow") return [180, 200, 100, 180];
  if (p?.landuse === "commercial" || p?.landuse === "retail") return [200, 160, 120, 180];
  if (p?.landuse === "cemetery") return [140, 160, 140, 180];
  if (p?.leisure === "park" || p?.leisure === "garden") return [100, 180, 100, 180];
  return [160, 160, 160, 160];
}

function landuseFillColor(p: any): [number, number, number, number] {
  const c = landuseColor(p);
  return [c[0], c[1], c[2], 50];
}

function waterwayColor(p: any): [number, number, number, number] {
  if (p?.waterway === "river") return [60, 140, 255, 220];
  if (p?.waterway === "canal") return [80, 160, 240, 200];
  if (p?.waterway === "stream") return [100, 180, 255, 180];
  return [80, 160, 255, 160]; // drain, ditch, etc.
}

function waterwayWidth(p: any): number {
  if (p?.waterway === "river") return 4;
  if (p?.waterway === "canal") return 3;
  if (p?.waterway === "stream") return 2;
  return 1;
}

function buildWaterwayTooltipHtml(p: Record<string, any>): string {
  const type = p.waterway ? p.waterway.charAt(0).toUpperCase() + p.waterway.slice(1) : "Waterway";
  const rows: string[] = [];
  if (p.name || p["name:fi"]) rows.push(`<div><b>${p.name ?? p["name:fi"]}</b></div>`);
  rows.push(`<div><b>Type:</b> ${type}</div>`);
  if (p.width) rows.push(`<div><b>Width:</b> ${p.width}m</div>`);
  rows.push(`<div style="margin-top:4px;color:#93a4c1;font-size:11px">Water obstacle — may require bridging or fording. Key factor in OAKOC obstacle analysis.</div>`);
  return `<div class="deck-tooltip-content">
    <div class="deck-tooltip-title">🌊 Waterway</div>
    ${rows.join("")}
  </div>`;
}

function landuseLabel(p: Record<string, any>): { type: string; description: string } {
  if (p.landuse === "forest" || p.natural === "wood") return { type: "Forest", description: "Wooded area — may restrict vehicle movement and limit visibility" };
  if (p.landuse === "wetland" || p.natural === "wetland") return { type: "Wetland", description: "Marshy/boggy terrain — NO-GO for wheeled vehicles, SLOW-GO for tracked" };
  if (p.natural === "water") return { type: "Water body", description: "Lake, river, or reservoir — obstacle requiring bridging or bypass" };
  if (p.landuse === "military") return { type: "Military area", description: "Restricted military zone — access controlled" };
  if (p.landuse === "industrial") return { type: "Industrial area", description: "Industrial zone — hard surfaces, potential logistics hub" };
  if (p.landuse === "residential") return { type: "Residential area", description: "Built-up area — urban terrain, limited maneuver space" };
  if (p.landuse === "farmland" || p.landuse === "meadow") return { type: "Agricultural land", description: "Open terrain — GO for most vehicles when dry, SLOW-GO when wet" };
  if (p.landuse === "commercial" || p.landuse === "retail") return { type: "Commercial area", description: "Built-up commercial zone — urban terrain" };
  if (p.landuse === "cemetery") return { type: "Cemetery", description: "Cemetery — restricted terrain" };
  if (p.leisure === "park" || p.leisure === "garden") return { type: "Park / Garden", description: "Green space — generally passable but may have obstacles" };
  if (p.natural === "heath" || p.natural === "scrub") return { type: "Heath / Scrub", description: "Low vegetation — generally passable" };
  if (p.natural === "bare_rock" || p.natural === "scree") return { type: "Rocky terrain", description: "Exposed rock — SLOW-GO, difficult for wheeled vehicles" };
  if (p.landuse === "quarry") return { type: "Quarry", description: "Excavation site — restricted access" };
  if (p.landuse) return { type: p.landuse.charAt(0).toUpperCase() + p.landuse.slice(1).replace(/_/g, " "), description: "" };
  if (p.natural) return { type: p.natural.charAt(0).toUpperCase() + p.natural.slice(1).replace(/_/g, " "), description: "" };
  if (p.leisure) return { type: p.leisure.charAt(0).toUpperCase() + p.leisure.slice(1).replace(/_/g, " "), description: "" };
  return { type: "Land cover", description: "" };
}

function buildLanduseTooltipHtml(p: Record<string, any>): string {
  const { type, description } = landuseLabel(p);
  const rows: string[] = [];
  if (p.name || p["name:fi"]) rows.push(`<div><b>${p.name ?? p["name:fi"]}</b></div>`);
  rows.push(`<div><b>Type:</b> ${type}</div>`);
  if (p.area) rows.push(ttRow("Area", p.area));
  if (description) rows.push(`<div style="margin-top:4px;color:#93a4c1;font-size:11px">${description}</div>`);
  return `<div class="deck-tooltip-content">
    <div class="deck-tooltip-title">🗺️ Land Use / Cover</div>
    ${rows.join("")}
  </div>`;
}

function satTrackColor(name: string): [number, number, number, number] {
  const n = name.toUpperCase();
  if (n.includes("COSMOS") || n.includes("LACROSSE")) return [190, 52, 52, 230]; // Military = red
  if (n.includes("SENTINEL")) return [48, 132, 68, 230]; // Earth resources = green
  if (n.includes("NOAA") || n.includes("METOP")) return [52, 112, 184, 230]; // Weather = blue
  if (n.includes("ISS") || n.includes("STATION")) return [181, 128, 34, 230]; // ISS = gold
  return [118, 88, 176, 220]; // Other = lavender
}

const VESSEL_MARKER_COLOR: [number, number, number, number] = [132, 74, 214, 235];
const VESSEL_TRACK_MAX_AGE_MS = 12 * 60 * 1000;
const VESSEL_TRACK_MAX_POINTS = 18;
const VESSEL_PROJECTION_MINUTES = 5;
const VESSEL_PROJECTION_STEPS = 9;

/** Cluster fill color by dominant radio type. */
const RADIO_CLUSTER_COLOR: Record<string, [number, number, number, number]> = {
  LTE:   [59, 130, 246, 200],  // blue
  NR:    [168, 85, 247, 200],  // purple
  UMTS:  [249, 115, 22, 200],  // orange
  GSM:   [34, 197, 94, 200],   // green
  NBIOT: [20, 184, 166, 200],  // teal
  CDMA:  [239, 68, 68, 200],   // red
};

const CELLTOWER_ICON_ATLAS =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">\n      <g fill="white">\n        <rect x="29" y="20" width="6" height="30" rx="2"/>\n        <rect x="22" y="30" width="6" height="20" rx="2"/>\n        <rect x="36" y="30" width="6" height="20" rx="2"/>\n        <path d="M17 14a22 22 0 0 1 6 4" stroke="white" stroke-width="3" fill="none" stroke-linecap="round"/>\n        <path d="M13 10a28 28 0 0 1 8 5" stroke="white" stroke-width="2.5" fill="none" stroke-linecap="round"/>\n        <path d="M47 14a22 22 0 0 0-6 4" stroke="white" stroke-width="3" fill="none" stroke-linecap="round"/>\n        <path d="M51 10a28 28 0 0 0-8 5" stroke="white" stroke-width="2.5" fill="none" stroke-linecap="round"/>\n        <circle cx="32" cy="14" r="4"/>\n        <rect x="20" y="50" width="24" height="4" rx="2"/>\n      </g>\n    </svg>`,
  );

// Facility icon sprite atlas: 10 icons in a 640×64 strip (each 64×64).
// Order: hospital, fuel, police, fire, airport, comms, power, wind, pylon, facility
const FACILITY_ICON_ATLAS =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="64" viewBox="0 0 960 64">
      <!-- hospital: "H" in circle (0,0) -->
      <g fill="white" transform="translate(0,0)">
        <circle cx="32" cy="32" r="24" fill="none" stroke="white" stroke-width="4"/>
        <rect x="20" y="18" width="5" height="28" rx="1"/>
        <rect x="39" y="18" width="5" height="28" rx="1"/>
        <rect x="25" y="29" width="14" height="5" rx="1"/>
      </g>
      <!-- fuel (64,0) -->
      <g fill="white" transform="translate(64,0)">
        <rect x="14" y="14" width="24" height="36" rx="3"/>
        <rect x="40" y="22" width="8" height="20" rx="2"/>
        <rect x="44" y="14" width="4" height="10" rx="1"/>
        <rect x="20" y="20" width="12" height="10" rx="1" fill="none" stroke="white" stroke-width="2"/>
      </g>
      <!-- police: star badge (128,0) -->
      <g fill="white" transform="translate(128,0)">
        <polygon points="32,4 37,20 54,20 40,30 45,46 32,36 19,46 24,30 10,20 27,20"/>
        <circle cx="32" cy="26" r="5" fill="none" stroke="white" stroke-width="2"/>
      </g>
      <!-- fire: flames (192,0) -->
      <g fill="white" transform="translate(192,0)">
        <path d="M32 4c0 0-6 8-8 14s-2 10 0 14c1.5 3 4 5 8 5s6.5-2 8-5c2-4 2-8 0-14S32 4 32 4z"/>
        <path d="M32 16c0 0-3 4-4 8s0 6 1 8c.8 1.5 2 2.5 3 2.5s2.2-1 3-2.5c1-2 1-4 0-8s-3-8-3-8z"/>
        <rect x="20" y="42" width="24" height="6" rx="3"/>
        <rect x="16" y="48" width="32" height="6" rx="3"/>
      </g>
      <!-- airport (256,0) -->
      <g fill="white" transform="translate(256,0)">
        <rect x="30" y="8" width="4" height="48" rx="2"/>
        <path d="M12 30l20-8v6l-16 6z"/>
        <path d="M52 30l-20-8v6l16 6z"/>
        <path d="M22 48l10-4v4l-8 4z"/>
        <path d="M42 48l-10-4v4l8 4z"/>
      </g>
      <!-- comms tower (320,0) -->
      <g fill="white" transform="translate(320,0)">
        <rect x="29" y="20" width="6" height="30" rx="2"/>
        <rect x="22" y="30" width="6" height="20" rx="2"/>
        <rect x="36" y="30" width="6" height="20" rx="2"/>
        <path d="M17 14a22 22 0 0 1 6 4" stroke="white" stroke-width="3" fill="none" stroke-linecap="round"/>
        <path d="M47 14a22 22 0 0 0-6 4" stroke="white" stroke-width="3" fill="none" stroke-linecap="round"/>
        <circle cx="32" cy="14" r="4"/>
        <rect x="20" y="50" width="24" height="4" rx="2"/>
      </g>
      <!-- power plant/lightning (384,0) -->
      <g fill="white" transform="translate(384,0)">
        <path d="M36 6L20 34h10l-4 24 20-30H34z"/>
      </g>
      <!-- wind turbine (448,0) -->
      <g fill="white" transform="translate(448,0)">
        <rect x="30" y="28" width="4" height="28" rx="1"/>
        <circle cx="32" cy="24" r="4"/>
        <path d="M32 24l-4-20c0-2 8-2 8 0z"/>
        <path d="M32 24l18 10c1 1.7-5 6-6.3 4.3z"/>
        <path d="M32 24l-18 10c-1 1.7 5 6 6.3 4.3z"/>
        <rect x="22" y="54" width="20" height="4" rx="2"/>
      </g>
      <!-- power pylon/tower (512,0) -->
      <g fill="white" transform="translate(512,0)">
        <path d="M26 56l6-30 6 30z" fill="none" stroke="white" stroke-width="3"/>
        <path d="M18 26h28" stroke="white" stroke-width="3" stroke-linecap="round"/>
        <path d="M22 18h20" stroke="white" stroke-width="2.5" stroke-linecap="round"/>
        <path d="M10 26l12-8" stroke="white" stroke-width="2" stroke-linecap="round"/>
        <path d="M54 26l-12-8" stroke="white" stroke-width="2" stroke-linecap="round"/>
        <circle cx="32" cy="12" r="3"/>
      </g>
      <!-- generic facility (576,0) -->
      <g fill="white" transform="translate(576,0)">
        <circle cx="32" cy="22" r="10" fill="none" stroke="white" stroke-width="3"/>
        <circle cx="32" cy="22" r="3"/>
        <path d="M32 34l-8 22h16z"/>
      </g>
      <!-- bridge (640,0): arch over road -->
      <g fill="white" transform="translate(640,0)">
        <path d="M8 44h48" stroke="white" stroke-width="3" fill="none" stroke-linecap="round"/>
        <path d="M12 44c0-16 10-28 20-28s20 12 20 28" stroke="white" stroke-width="3" fill="none"/>
        <rect x="18" y="44" width="4" height="12" rx="1"/>
        <rect x="30" y="44" width="4" height="12" rx="1"/>
        <rect x="42" y="44" width="4" height="12" rx="1"/>
      </g>
      <!-- tunnel (704,0): portal arch -->
      <g fill="white" transform="translate(704,0)">
        <path d="M10 54h44" stroke="white" stroke-width="3" fill="none" stroke-linecap="round"/>
        <path d="M12 54V32a20 20 0 0 1 40 0v22" stroke="white" stroke-width="3" fill="none"/>
        <path d="M18 54V36a14 14 0 0 1 28 0v18" stroke="white" stroke-width="2" fill="none" stroke-dasharray="3 2"/>
      </g>
      <!-- rail station (768,0): building with platform -->
      <g fill="white" transform="translate(768,0)">
        <rect x="16" y="20" width="32" height="28" rx="3"/>
        <path d="M12 20l20-12 20 12" stroke="white" stroke-width="3" fill="none" stroke-linejoin="round"/>
        <rect x="12" y="48" width="40" height="6" rx="2"/>
        <rect x="24" y="28" width="16" height="12" rx="2" fill="none" stroke="white" stroke-width="2"/>
        <path d="M32 28v12" stroke="white" stroke-width="1.5"/>
      </g>
      <!-- water supply (832,0): droplet -->
      <g fill="white" transform="translate(832,0)">
        <path d="M32 8c0 0-14 16-14 26a14 14 0 0 0 28 0c0-10-14-26-14-26z"/>
        <path d="M26 36a6 6 0 0 0 6 6" stroke="white" stroke-width="2" fill="none" stroke-linecap="round" opacity="0.5"/>
      </g>
      <!-- military (896,0): shield with star -->
      <g fill="white" transform="translate(896,0)">
        <path d="M32 6L12 16v16c0 12 8 20 20 24 12-4 20-12 20-24V16z" fill="none" stroke="white" stroke-width="3"/>
        <polygon points="32,18 34,26 42,26 36,30 38,38 32,34 26,38 28,30 22,26 30,26"/>
      </g>
    </svg>`,
  );

const ICON_W = 64;
const FACILITY_ICON_MAPPING: Record<string, { x: number; y: number; width: number; height: number; mask: boolean }> = {
  hospital: { x: 0,        y: 0, width: ICON_W, height: ICON_W, mask: true },
  fuel:     { x: ICON_W,   y: 0, width: ICON_W, height: ICON_W, mask: true },
  police:   { x: ICON_W*2, y: 0, width: ICON_W, height: ICON_W, mask: true },
  fire:     { x: ICON_W*3, y: 0, width: ICON_W, height: ICON_W, mask: true },
  airport:  { x: ICON_W*4, y: 0, width: ICON_W, height: ICON_W, mask: true },
  comms:    { x: ICON_W*5, y: 0, width: ICON_W, height: ICON_W, mask: true },
  power:    { x: ICON_W*6, y: 0, width: ICON_W, height: ICON_W, mask: true },
  wind:     { x: ICON_W*7, y: 0, width: ICON_W, height: ICON_W, mask: true },
  pylon:    { x: ICON_W*8, y: 0, width: ICON_W, height: ICON_W, mask: true },
  facility: { x: ICON_W*9, y: 0, width: ICON_W, height: ICON_W, mask: true },
  bridge:      { x: ICON_W*10, y: 0, width: ICON_W, height: ICON_W, mask: true },
  tunnel:      { x: ICON_W*11, y: 0, width: ICON_W, height: ICON_W, mask: true },
  railStation: { x: ICON_W*12, y: 0, width: ICON_W, height: ICON_W, mask: true },
  water:       { x: ICON_W*13, y: 0, width: ICON_W, height: ICON_W, mask: true },
  military:    { x: ICON_W*14, y: 0, width: ICON_W, height: ICON_W, mask: true },
};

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

const SHIP_ICON_ATLAS =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
      <g fill="white">
        <path d="M32 5 47 21l-4 31c-.3 2.3-2.2 4-4.5 4h-13c-2.3 0-4.2-1.7-4.5-4l-4-31z"/>
        <rect x="25" y="24" width="14" height="18" rx="3" fill="none" stroke="white" stroke-width="4"/>
        <path d="M24 48h16v5H24z"/>
      </g>
    </svg>`,
  );

const AIRCRAFT_ICON_ATLAS =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">
      <g fill="white">
        <path d="M32 4l3 20h22l-3 6H35l-1 14 8 6v4l-10-3-10 3v-4l8-6-1-14H7l-3-6h22z"/>
      </g>
    </svg>`,
  );

const SCENARIO_ICON_ATLAS =
  "data:image/svg+xml;utf8," +
  encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="64" viewBox="0 0 320 64">
      <g fill="white" transform="translate(0,0)">
        <path d="M32 5 47 21l-4 31c-.3 2.3-2.2 4-4.5 4h-13c-2.3 0-4.2-1.7-4.5-4l-4-31z"/>
        <rect x="25" y="24" width="14" height="18" rx="3" fill="none" stroke="white" stroke-width="4"/>
      </g>
      <g fill="white" transform="translate(64,0)">
        <rect x="30" y="8" width="4" height="48" rx="2"/>
        <path d="M12 30l20-8v6l-16 6z"/>
        <path d="M52 30l-20-8v6l16 6z"/>
        <path d="M22 48l10-4v4l-8 4z"/>
        <path d="M42 48l-10-4v4l8 4z"/>
      </g>
      <g fill="white" transform="translate(128,0)">
        <rect x="12" y="22" width="34" height="20" rx="4"/>
        <path d="M46 28h8l6 8v6H46z"/>
        <circle cx="22" cy="46" r="6"/>
        <circle cx="48" cy="46" r="6"/>
      </g>
      <g fill="white" transform="translate(192,0)">
        <circle cx="32" cy="18" r="9"/>
        <path d="M20 54c1-16 7-24 12-24s11 8 12 24z"/>
      </g>
      <g fill="white" transform="translate(256,0)">
        <circle cx="32" cy="32" r="20" fill="none" stroke="white" stroke-width="4"/>
        <circle cx="32" cy="32" r="8"/>
      </g>
    </svg>`,
  );

const SCENARIO_ICON_MAPPING = {
  ship: { x: 0, y: 0, width: ICON_W, height: ICON_W, mask: true },
  aircraft: { x: ICON_W, y: 0, width: ICON_W, height: ICON_W, mask: true },
  vehicle: { x: ICON_W * 2, y: 0, width: ICON_W, height: ICON_W, mask: true },
  civilian: { x: ICON_W * 3, y: 0, width: ICON_W, height: ICON_W, mask: true },
  unit: { x: ICON_W * 4, y: 0, width: ICON_W, height: ICON_W, mask: true },
};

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

function satelliteMarkerColor(name: string): [number, number, number, number] {
  return satTrackColor(name);
}

function satelliteIconSize(zoom: number): number {
  return Math.round(Math.min(72, Math.max(28, 18 + zoom * 4)));
}

function satelliteHaloSize(zoom: number): number {
  return Math.round(Math.min(42, Math.max(18, 10 + zoom * 2.5)));
}

interface VesselTrackSegment {
  mmsi: number;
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

function buildVesselTrackSegments(vessel: AisVessel): VesselTrackSegment[] {
  const latestTimestamp = Date.parse(vessel.timestamp);
  const track = (vessel.track ?? [])
    .filter((point) => latestTimestamp - Date.parse(point.timestamp) <= VESSEL_TRACK_MAX_AGE_MS)
    .sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp))
    .slice(-VESSEL_TRACK_MAX_POINTS);
  return track.slice(0, -1).map((point, index) => ({
    mmsi: vessel.mmsi,
    path: [
      [point.lon, point.lat],
      [track[index + 1].lon, track[index + 1].lat],
    ],
    fade: (index + 1) / Math.max(1, track.length - 1),
  }));
}

function buildProjectedVesselSegments(vessel: AisVessel): VesselTrackSegment[] {
  const bearingDeg = vesselForwardBearing(vessel);
  if (vessel.speedKnots == null || vessel.speedKnots <= 0 || vessel.speedKnots > 60 || bearingDeg == null) return [];
  const [lon, lat] = vessel.position.geometry.coordinates as [number, number];
  const { speedKnots } = vessel;
  const points: AisTrackPoint[] = Array.from({ length: VESSEL_PROJECTION_STEPS }, (_, index) => {
    const minutesAhead = (VESSEL_PROJECTION_MINUTES / (VESSEL_PROJECTION_STEPS - 1)) * index;
    const distanceKm = speedKnots * (minutesAhead / 60) * 1.852;
    const projected = turf.destination([lon, lat], distanceKm, bearingDeg, { units: "kilometers" });
    const [projectedLon, projectedLat] = projected.geometry.coordinates;
    return { lon: projectedLon, lat: projectedLat, timestamp: vessel.timestamp };
  });
  return points.slice(0, -1).map((point, index) => ({
    mmsi: vessel.mmsi,
    path: [
      [point.lon, point.lat] as [number, number],
      [points[index + 1].lon, points[index + 1].lat] as [number, number],
    ],
    fade: 1 - index / Math.max(1, points.length - 1),
  })).filter((_, index) => index % 3 < 2);
}

function vesselMarkerAngle(vessel: AisVessel): number {
  return vesselForwardBearing(vessel) ?? 0;
}

function vesselForwardBearing(vessel: AisVessel): number | null {
  return validCourse(vessel.headingDeg) ?? validCourse(vessel.courseDeg);
}

function validCourse(value: number | undefined): number | null {
  if (value == null || !Number.isFinite(value) || value < 0 || value > 360) return null;
  return value === 360 ? 0 : value;
}

// --- Military symbol data URL cache (for deck.gl IconLayer) ---
const _milSymCache = new Map<string, string>();
function milSymbolDataUrl(sidc: string): string {
  if (_milSymCache.has(sidc)) return _milSymCache.get(sidc)!;
  try {
    const svg = new ms.Symbol(sidc, { size: 64 }).asSVG();
    const url = `data:image/svg+xml;base64,${btoa(unescape(encodeURIComponent(svg)))}`;
    _milSymCache.set(sidc, url);
    return url;
  } catch {
    return "";
  }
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
