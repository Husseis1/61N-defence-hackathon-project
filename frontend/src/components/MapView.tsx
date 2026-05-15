import {
  Cartesian2,
  Cartesian3,
  Color,
  GeoJsonDataSource,
  HeightReference,
  ImageryLayer,
  OpenStreetMapImageryProvider,
  Viewer,
} from "cesium";
import { useEffect, useRef } from "react";
import { REGION_PRESETS, useStore } from "../store";

export function MapView() {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const viewerRef = useRef<Viewer | null>(null);

  const region = useStore((s) => s.region);
  const layers = useStore((s) => s.layers);
  const osm = useStore((s) => s.osm);
  const vessels = useStore((s) => s.vessels);

  useEffect(() => {
    if (!containerRef.current || viewerRef.current) return;

    const viewer = new Viewer(containerRef.current, {
      animation: false,
      timeline: false,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      sceneModePicker: false,
      navigationHelpButton: false,
      baseLayer: new ImageryLayer(
        new OpenStreetMapImageryProvider({
          url: "https://tile.openstreetmap.org/",
        }),
      ),
    });

    viewerRef.current = viewer;

    return () => {
      viewer.destroy();
      viewerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const preset = REGION_PRESETS[region];
    viewer.camera.flyTo({
      destination: Cartesian3.fromDegrees(preset.center[0], preset.center[1], 900_000),
    });
  }, [region]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;

    viewer.dataSources.removeAll();
    viewer.entities.removeAll();

    const visibleCollections = [
      ["roads", osm.roads],
      ["bridges", osm.bridges],
      ["infrastructure", osm.infrastructure],
      ["landuse", osm.landuse],
    ] as const;

    visibleCollections.forEach(([layerId, collection]) => {
      if (!layers[layerId] || !collection) return;

      GeoJsonDataSource.load(collection, styleForLayer(layerId)).then((source) => {
        if (!viewer.isDestroyed()) viewer.dataSources.add(source);
      });
    });

    if (layers.ais) {
      vessels.forEach((vessel) => {
        const [lon, lat] = vessel.position.geometry.coordinates;
        viewer.entities.add({
          id: `vessel-${vessel.mmsi}`,
          name: vessel.shipName ?? `MMSI ${vessel.mmsi}`,
          position: Cartesian3.fromDegrees(lon, lat),
          point: {
            pixelSize: 9,
            color: Color.CYAN,
            heightReference: HeightReference.CLAMP_TO_GROUND,
          },
          label: {
            text: vessel.shipName ?? `${vessel.mmsi}`,
            font: "12px sans-serif",
            fillColor: Color.WHITE,
            pixelOffset: new Cartesian2(0, -18),
          },
        });
      });
    }
  }, [layers, osm, vessels]);

  return <div ref={containerRef} className="map-container globe" />;
}

function styleForLayer(layerId: "roads" | "bridges" | "infrastructure" | "landuse") {
  switch (layerId) {
    case "roads":
      return {
        clampToGround: true,
        stroke: Color.fromCssColorString("#f59e0b"),
        fill: Color.TRANSPARENT,
        strokeWidth: 3,
      };
    case "bridges":
      return {
        clampToGround: true,
        stroke: Color.fromCssColorString("#fb7185"),
        fill: Color.fromCssColorString("#fb7185").withAlpha(0.2),
        strokeWidth: 4,
      };
    case "infrastructure":
      return {
        clampToGround: true,
        markerColor: Color.fromCssColorString("#38bdf8"),
        stroke: Color.fromCssColorString("#38bdf8"),
        fill: Color.fromCssColorString("#38bdf8").withAlpha(0.2),
        strokeWidth: 2,
      };
    case "landuse":
      return {
        clampToGround: true,
        stroke: Color.fromCssColorString("#22c55e"),
        fill: Color.fromCssColorString("#22c55e").withAlpha(0.16),
        strokeWidth: 2,
      };
  }
}
