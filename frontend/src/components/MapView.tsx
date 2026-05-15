import { useEffect, useRef } from "react";
import maplibregl, { Map as MlMap } from "maplibre-gl";
import { MapboxOverlay } from "@deck.gl/mapbox";
import { GeoJsonLayer, IconLayer, ScatterplotLayer, PathLayer } from "@deck.gl/layers";
import { HeatmapLayer } from "@deck.gl/aggregation-layers";
import type { Feature, FeatureCollection } from "geojson";
import type { PopulatedPlace, SatellitePosition } from "@ipb/shared";
import { useStore, REGION_PRESETS } from "../store";

const STYLE_URL = "https://tiles.openfreemap.org/styles/liberty";

export function MapView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<MlMap | null>(null);
  const overlayRef = useRef<MapboxOverlay | null>(null);

  const region = useStore((s) => s.region);
  const layers = useStore((s) => s.layers);
  const osm = useStore((s) => s.osm);
  const vessels = useStore((s) => s.vessels);
  const satellite = useStore((s) => s.satellite);
  const population = useStore((s) => s.population);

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

    mapRef.current = map;
    overlayRef.current = overlay;

    return () => {
      map.remove();
      mapRef.current = null;
      overlayRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Fly to new region when the user changes presets.
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    const preset = REGION_PRESETS[region];
    map.flyTo({ center: preset.center, zoom: preset.zoom, essential: true });
  }, [region]);

  // Update deck.gl layers whenever data or visibility changes.
  useEffect(() => {
    const overlay = overlayRef.current;
    if (!overlay) return;

    const deckLayers: any[] = [];

    // Population density heatmap (rendered first = underneath other layers)
    if (layers.population && population?.places.length) {
      deckLayers.push(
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
      );
    }

    if (layers.landuse && osm.landuse) {
      deckLayers.push(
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
      deckLayers.push(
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
      deckLayers.push(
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
      deckLayers.push(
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

    if (layers.ais && vessels.length > 0) {
      deckLayers.push(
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
      );
    }

    // Satellite ground-track paths (grouped by satId into path segments).
    if (layers.satellites && satellite?.positions.length) {
      const tracksBySat = new Map<number, SatellitePosition[]>();
      for (const pos of satellite.positions) {
        let arr = tracksBySat.get(pos.satId);
        if (!arr) {
          arr = [];
          tracksBySat.set(pos.satId, arr);
        }
        arr.push(pos);
      }
      const paths = Array.from(tracksBySat.entries()).map(([satId, positions]) => ({
        satId,
        satName: positions[0].satName,
        path: positions.map((p) => [p.lon, p.lat]),
      }));
      deckLayers.push(
        new PathLayer({
          id: "satellite-tracks",
          data: paths,
          getPath: (d) => d.path as [number, number][],
          getColor: (d) => satTrackColor(d.satName),
          getWidth: 2,
          widthMinPixels: 2,
          pickable: true,
          jointRounded: true,
          capRounded: true,
        }),
      );
      // Current position dot (first position of each satellite = "now").
      const currentPositions = Array.from(tracksBySat.values()).map((arr) => arr[0]);
      deckLayers.push(
        new ScatterplotLayer({
          id: "satellite-current-pos",
          data: currentPositions,
          getPosition: (d) => [d.lon, d.lat] as [number, number],
          getFillColor: (d) => satTrackColor(d.satName),
          getRadius: 6,
          radiusMinPixels: 5,
          radiusMaxPixels: 8,
          pickable: true,
          stroked: true,
          getLineColor: [255, 255, 255, 200],
          getLineWidth: 2,
          lineWidthMinPixels: 1,
        }),
      );
    }

    overlay.setProps({ layers: deckLayers });
  }, [layers, osm, vessels, satellite, population]);

  return <div ref={containerRef} className="map-container" style={{ width: "100%", height: "100%" }} />;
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
