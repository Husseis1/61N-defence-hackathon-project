export type Geometry = {
  type: string;
  coordinates: unknown;
};

export type GeoFeature = {
  id: string;
  geometry: Geometry;
  timestamp: string | null;
  source: string;
  confidence: number;
  layer_type: string;
  properties: Record<string, unknown>;
};

export type AOI = {
  id: string;
  name: string;
  center: [number, number];
  bbox: [number, number, number, number];
  description: string;
};

export type SatellitePosition = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  altitude_km: number;
  timestamp: string;
};

export type OverpassWindow = {
  satellite_id: string;
  aoi_id: string;
  start: string;
  end: string;
  max_elevation_deg: number;
};

export type MissionBrief = {
  objective?: string | null;
  forces?: string | null;
  roe?: string | null;
  timeline?: string | null;
};

export type MapAction = {
  type: "route" | "marker" | "polygon" | "highlight";
  geometry: Geometry;
  label: string;
  style: Record<string, string>;
};

export type MissionPlan = {
  summary: string;
  assessment: Record<string, string>;
  map_actions: MapAction[];
};
