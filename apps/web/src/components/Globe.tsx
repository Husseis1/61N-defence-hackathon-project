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

import type { AOI, GeoFeature, MapAction, SatellitePosition } from "../types";

function toCollection(features: GeoFeature[]) {
  return {
    type: "FeatureCollection",
    features: features.map((feature) => ({
      type: "Feature",
      geometry: feature.geometry,
      properties: feature.properties,
    })),
  };
}

export function Globe({
  aoi,
  layers,
  satellites,
  mapActions,
  enabledLayers,
}: {
  aoi?: AOI;
  layers: Record<string, GeoFeature[]>;
  satellites: SatellitePosition[];
  mapActions: MapAction[];
  enabledLayers: Record<string, boolean>;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Viewer | null>(null);

  useEffect(() => {
    if (!containerRef.current || viewerRef.current) return;
    viewerRef.current = new Viewer(containerRef.current, {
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
    return () => {
      viewerRef.current?.destroy();
      viewerRef.current = null;
    };
  }, []);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || !aoi) return;
    viewer.camera.flyTo({
      destination: Cartesian3.fromDegrees(aoi.center[1], aoi.center[0], 900000),
    });
  }, [aoi]);

  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    let cancelled = false;

    viewer.dataSources.removeAll();
    viewer.entities.removeAll();

    Object.entries(layers).forEach(([layerId, features]) => {
      if (!enabledLayers[layerId] || features.length === 0) return;
      GeoJsonDataSource.load(toCollection(features), {
        clampToGround: true,
        stroke: Color.fromCssColorString("#22c55e"),
        fill: Color.fromCssColorString("#22c55e").withAlpha(0.18),
        strokeWidth: 3,
      }).then((dataSource) => {
        if (cancelled || viewer.isDestroyed()) return;
        viewer.dataSources.add(dataSource);
      });
    });
    if (enabledLayers.satellites) {
      satellites.forEach((satellite) => {
        viewer.entities.add({
          id: satellite.id,
          name: satellite.name,
          position: Cartesian3.fromDegrees(satellite.longitude, satellite.latitude, satellite.altitude_km * 1000),
          point: { pixelSize: 10, color: Color.CYAN },
          label: {
            text: satellite.name,
            font: "12px sans-serif",
            fillColor: Color.WHITE,
            pixelOffset: new Cartesian2(0, -18),
          },
        });
      });
    }
    mapActions.forEach((action) => {
      if (action.type === "marker") {
        const [lon, lat] = action.geometry.coordinates as [number, number];
        viewer.entities.add({
          position: Cartesian3.fromDegrees(lon, lat),
          point: { pixelSize: 12, color: Color.RED, heightReference: HeightReference.CLAMP_TO_GROUND },
          label: { text: action.label, font: "12px sans-serif", fillColor: Color.WHITE },
        });
      }
    });
    const vectorActions = mapActions.filter((action) => action.type !== "marker");
    if (vectorActions.length > 0) {
      GeoJsonDataSource.load(
        {
          type: "FeatureCollection",
          features: vectorActions.map((action) => ({
            type: "Feature",
            geometry: action.geometry,
            properties: { label: action.label },
          })),
        },
        {
          clampToGround: true,
          stroke: Color.fromCssColorString("#f59e0b"),
          fill: Color.fromCssColorString("#22c55e").withAlpha(0.2),
          strokeWidth: 4,
        },
      ).then((dataSource) => {
        if (cancelled || viewer.isDestroyed()) return;
        viewer.dataSources.add(dataSource);
      });
    }

    return () => {
      cancelled = true;
    };
  }, [layers, satellites, mapActions, enabledLayers]);

  return <div className="globe" ref={containerRef} />;
}
