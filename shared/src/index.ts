// Shared types for the IPB Automation tool.
// Kept framework-agnostic so both frontend and backend can import.

import type { Feature, Polygon, Point } from "geojson";

/** A user-defined Area of Operations. */
export interface AreaOfOperations {
  id: string;
  name: string;
  polygon: Feature<Polygon>;
  /** AOI buffer distance in kilometers around the AO. */
  aoiBufferKm: number;
  createdAt: string;
}

/** Bounding box: [minLon, minLat, maxLon, maxLat]. */
export type BBox = [number, number, number, number];

/** Predefined Finland target regions for the 61N challenge. */
export type TargetRegion = "archipelago-sea" | "north-karelia" | "lapland";

export interface RegionPreset {
  id: TargetRegion;
  name: string;
  description: string;
  center: [number, number]; // [lon, lat]
  zoom: number;
  bbox: BBox;
}

export const REGION_PRESETS: Record<TargetRegion, RegionPreset> = {
  "archipelago-sea": {
    id: "archipelago-sea",
    name: "Archipelago Sea",
    description: "Littoral environment, island chains, maritime chokepoints",
    center: [21.25, 60.25],
    zoom: 8,
    bbox: [19.5, 59.8, 23.0, 60.8],
  },
  "north-karelia": {
    id: "north-karelia",
    name: "North Karelia",
    description: "Forested terrain, limited road network, river crossings",
    center: [29.8, 62.9],
    zoom: 7,
    bbox: [28.5, 62.0, 31.5, 64.0],
  },
  lapland: {
    id: "lapland",
    name: "Lapland (Käsivarsi)",
    description: "Sub-arctic, sparse infrastructure, extreme terrain",
    center: [21.5, 68.7],
    zoom: 7,
    bbox: [20.0, 68.0, 23.5, 69.5],
  },
};

// ---------- Data source status ----------

export type SourceStatus = "available" | "partial" | "unavailable" | "fallback";

export interface DataSourceStatus {
  id: string;
  name: string;
  category:
    | "terrain"
    | "weather"
    | "infrastructure"
    | "demographics"
    | "maritime"
    | "satellite"
    | "telecom"
    | "basemap";
  status: SourceStatus;
  lastUpdated?: string;
  message?: string;
  fallbackUsed?: string;
}

// ---------- Weather effects ----------

export type OperationalSeverity = "none" | "low" | "medium" | "high" | "critical";

export interface WeatherForecastPoint {
  time: string; // ISO timestamp
  temperatureC: number;
  windSpeedMs: number;
  windGustMs?: number;
  windDirectionDeg?: number;
  precipitationMm: number;
  visibilityKm?: number;
  cloudCoverPct?: number;
  humidityPct?: number;
}

export interface WeatherImpactFlag {
  time: string;
  factor: "wind" | "visibility" | "precipitation" | "temperature" | "cloud";
  value: number;
  unit: string;
  severity: OperationalSeverity;
  impact: string; // human-readable impact description
}

export interface WeatherAnalysis {
  forecast: WeatherForecastPoint[];
  impacts: WeatherImpactFlag[];
  source: string;
  retrievedAt: string;
}

// ---------- Infrastructure / OSM features ----------

export interface OsmFeatureCollection {
  type: "FeatureCollection";
  features: Feature[];
  meta: {
    bbox: BBox;
    retrievedAt: string;
    elementCount: number;
  };
}

// ---------- AIS Maritime ----------

export interface AisVessel {
  mmsi: number;
  shipName?: string;
  shipType?: number;
  destination?: string;
  position: Feature<Point>;
  track?: AisTrackPoint[];
  speedKnots?: number;
  courseDeg?: number;
  headingDeg?: number;
  navStatus?: number;
  timestamp: string;
}

export interface AisTrackPoint {
  lon: number;
  lat: number;
  timestamp: string;
}

// ---------- API response envelope ----------

export interface ApiResponse<T> {
  data: T | null;
  source: DataSourceStatus;
  error?: string;
}

// ---------- Light & illumination ----------

export interface LightTableEntry {
  date: string; // ISO date
  sunrise: string;
  sunset: string;
  beginCivilTwilight: string; // BMCT
  endCivilTwilight: string; // EECT
  moonPhase: number; // 0-1
  moonIllumination: number; // 0-1
}

// ---------- Satellite overpass ----------

/** A single satellite pass over an observer/AO. */
export interface SatellitePass {
  satId: number;
  satName: string;
  /** Start of pass — ISO timestamp */
  startUTC: string;
  /** Max-elevation moment — ISO timestamp */
  maxUTC: string;
  /** End of pass — ISO timestamp */
  endUTC: string;
  /** Max elevation during this pass (degrees above horizon) */
  maxElevation: number;
  startAzimuth: number;
  startAzCompass: string;
  maxAzimuth: number;
  maxAzCompass: string;
  endAzimuth: number;
  endAzCompass: string;
  /** Duration in seconds */
  duration: number;
  /** Category label for display (e.g. "Military", "Earth Resources") */
  category: string;
}

/** Ground-track position for map display. */
export interface SatellitePosition {
  satId: number;
  satName: string;
  lat: number;
  lon: number;
  alt: number;
  timestamp: string;
  phase: "past" | "current" | "future";
}

/** Full satellite analysis result from the backend. */
export interface SatelliteAnalysis {
  passes: SatellitePass[];
  positions: SatellitePosition[];
  observerLat: number;
  observerLon: number;
  retrievedAt: string;
}

// ---------- Population density ----------

/** A populated place with population data (OSM + estimates). */
export interface PopulatedPlace {
  name: string;
  lat: number;
  lon: number;
  population: number;
  placeType: string;
}

/** Population density analysis for a bounding box. */
export interface PopulationAnalysis {
  places: PopulatedPlace[];
  totalPopulation: number;
  areaKm2: number;
  avgDensityPerKm2: number;
  worldpopTotal?: number;
  demographics?: {
    municipalities: { code: string; name: string; population: number; lat: number; lon: number }[];
    ageGroups: Record<string, number>;
    genderSplit: { male: number; female: number };
  };
  source: string;
  retrievedAt: string;
}

// ---------- Mission planning chat ----------

export interface MissionBrief {
  objective?: string;
  endState?: string;
  forces?: string;
  constraints?: string;
  timeline?: string;
  riskTolerance?: string;
  support?: string;
}

export interface MissionContextSummary {
  regionName: string;
  regionDescription: string;
  bbox: BBox;
  roadsLoaded: number;
  bridgesLoaded: number;
  tunnelsLoaded: number;
  facilitiesLoaded: number;
  vesselCount: number;
  satellitePasses: number;
  populationEstimate?: number;
  mcooCells?: number;
  chokepointCount?: number;
  currentWeather?: {
    temperatureC: number;
    windSpeedMs: number;
    precipitationMm: number;
    visibilityKm?: number;
    cloudCoverPct?: number;
  };
  weatherHighlights: string[];
  lightHighlights: string[];
  mobility?: {
    goPercent: number;
    slowGoPercent: number;
    noGoPercent: number;
    avgElevation: number;
    maxSlope: number;
  };
  roadNetwork?: {
    totalRoadKm: number;
    segments: number;
    bridges: number;
    restrictedBridges: number;
    mainClasses: string[];
  };
  topChokepoints: string[];
  populationCenters: string[];
  maritimeContacts: string[];
  upcomingSatellitePasses: string[];
  mapAnchors?: MapAnchor[];
}

export interface MapAnchor {
  id: string;
  label: string;
  kind: "population" | "chokepoint";
  lon: number;
  lat: number;
}

export interface MissionPlan {
  summary: string;
  recommendedApproach: string[];
  keyRisks: string[];
  dataUsed: string[];
}

export type ScenarioEntityKind = "friendly" | "civilian" | "support";
export type ScenarioEntityStatus = "moving" | "holding" | "delayed" | "evacuating";

export interface ScenarioWaypoint {
  x: number;
  y: number;
}

export interface ScenarioEntity {
  id: string;
  label: string;
  kind: ScenarioEntityKind;
  status: ScenarioEntityStatus;
  path: ScenarioWaypoint[];
  startAnchorId?: string;
  goalAnchorId?: string;
  startPosition?: {
    lon: number;
    lat: number;
  };
  goalPosition?: {
    lon: number;
    lat: number;
  };
}

export interface ScenarioPlayback {
  title: string;
  durationSeconds: number;
  entities: ScenarioEntity[];
  notes: string[];
}

export interface ScenarioPlaybackRequest {
  brief: MissionBrief;
  context: MissionContextSummary;
  plan: MissionPlan;
}

export interface MissionChatRequest {
  message: string;
  brief: MissionBrief;
  context: MissionContextSummary;
  mode?: "plan" | "chat";
}

export interface MissionChatResponse {
  reply: string;
  brief: MissionBrief;
  readyForPlan: boolean;
  plan?: MissionPlan;
}

export interface MissionPlanningStatus {
  stage: "brief" | "context" | "model" | "synthesis";
  label: string;
  progress: number;
}

export interface MissionDraftUpdate {
  content: string;
}

// ---------- Digiroad (Finnish road network) ----------

export interface DigiroadSegment {
  id: string;
  roadClass: number;
  roadClassDesc: string;
  speedLimit?: number;
  surfaceType?: string;
  geometry: [number, number][]; // [lon, lat][]
}

export interface DigiroadBridge {
  id: string;
  name?: string;
  lat: number;
  lon: number;
  loadCapacity?: number; // tonnes
  length?: number; // metres
  width?: number; // metres
  condition?: string;
  heightLimit?: number; // metres
  maxAxleLoad?: number; // tonnes
  material?: string;
  structure?: string;
  lanes?: number;
  surface?: string;
  ref?: string;
  operator?: string;
}

export interface DigiroadTunnel {
  id: string;
  name?: string;
  geometry: [number, number][]; // [lon, lat][]
  center: [number, number]; // [lon, lat] midpoint
  heightLimit?: number;
  widthLimit?: number;
  weightLimit?: number;
  length?: number;
  lanes?: number;
  surface?: string;
  tunnelType?: string;
}

export interface RailSegment {
  id: string;
  name?: string;
  geometry: [number, number][]; // [lon, lat][]
  usage?: string;
  electrified?: string;
  gauge?: number;
  maxSpeed?: number;
  operator?: string;
  isBridge?: boolean;
  isTunnel?: boolean;
}

export interface RailStation {
  id: string;
  name?: string;
  lat: number;
  lon: number;
  operator?: string;
  platforms?: number;
  usage?: string;
  isHalt?: boolean;
}

export interface DigiroadAnalysis {
  segments: DigiroadSegment[];
  bridges: DigiroadBridge[];
  tunnels: DigiroadTunnel[];
  railSegments: RailSegment[];
  railStations: RailStation[];
  totalRoadKm: number;
  roadClassBreakdown: Record<string, number>;
  source: string;
  retrievedAt: string;
}

// ---------- MCOO / Mobility ----------

export type MobilityClass = "go" | "slow-go" | "no-go";

export interface McooCell {
  center: [number, number]; // [lon, lat]
  bounds: [number, number, number, number]; // [minLon, minLat, maxLon, maxLat]
  classification: MobilityClass;
  slope: number;
  elevation: number;
  landCover: string;
  factors: string[];
}

export interface McooAnalysis {
  grid: McooCell[];
  resolution: number;
  totalCells: number;
  goCount: number;
  slowGoCount: number;
  noGoCount: number;
  avgElevation: number;
  maxSlope: number;
  source: string;
  retrievedAt: string;
}

// ---------- Chokepoint Detection ----------

export interface ChokepointNode {
  id: string;
  lat: number;
  lon: number;
  centralityScore: number;
  /** Normalized 0–1 (1 = most critical) */
  normalizedScore: number;
  connectedRoads: number;
  roadNames: string[];
}

export interface ChokepointEdge {
  id: string;
  from: [number, number]; // [lon, lat]
  to: [number, number];
  path: [number, number][]; // full geometry
  centralityScore: number;
  normalizedScore: number;
  roadName?: string;
  roadClass?: string;
}

export interface ChokepointAnalysis {
  nodes: ChokepointNode[];
  edges: ChokepointEdge[];
  graphStats: {
    totalNodes: number;
    totalEdges: number;
    components: number;
  };
  source: string;
  retrievedAt: string;
}

// ---------- Cell Towers ----------

export type RadioType = "GSM" | "UMTS" | "LTE" | "NR" | "NBIOT" | "CDMA";

export interface CellTower {
  lat: number;
  lon: number;
  radio: RadioType;
  /** Estimated coverage radius in metres */
  range: number;
  mcc: number;
  mnc: number;
  lac: number;
  cellId: number;
  averageSignalStrength?: number;
  samples: number;
  operator?: string;
}

export interface CellTowerAnalysis {
  towers: CellTower[];
  totalCount: number;
  radioBreakdown: Record<string, number>;
  avgRangeM: number;
  source: string;
  retrievedAt: string;
}
