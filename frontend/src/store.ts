import { create } from "zustand";
import type {
  AisVessel,
  BBox,
  CellTower,
  CellTowerAnalysis,
  ChokepointAnalysis,
  DataSourceStatus,
  DigiroadAnalysis,
  LightTableEntry,
  McooAnalysis,
  OsmFeatureCollection,
  PopulationAnalysis,
  SatelliteAnalysis,
  ScenarioPlayback,
  TargetRegion,
  WeatherAnalysis,
} from "@ipb/shared";
import { REGION_PRESETS } from "@ipb/shared";

/** Composite unique key for a cell tower. */
export function towerKey(t: CellTower): string {
  return `${t.mcc}-${t.mnc}-${t.lac}-${t.cellId}`;
}
import type { Feature, Polygon } from "geojson";

export type OsmLayerId = "roads" | "bridges" | "tunnels" | "infrastructure" | "landuse";

export type MapViewMode = "classic" | "terrain";

export type LayerId =
  | "infrastructure"
  | "landuse"
  | "ais"
  | "satellites"
  | "population"
  | "mcoo"
  | "roadNetwork"
  | "celltowers"
  | "terrain3d"
  | "buildings";

export interface VisibleLayers {
  infrastructure: boolean;
  landuse: boolean;
  ais: boolean;
  satellites: boolean;
  population: boolean;
  mcoo: boolean;
  roadNetwork: boolean;
  celltowers: boolean;
  terrain3d: boolean;
  buildings: boolean;
}

export interface VisibleSatelliteLayers {
  path: boolean;
  trajectory: boolean;
}

export interface VisibleMaritimeLayers {
  path: boolean;
  trajectory: boolean;
}

export interface VisibleFacilityLayers {
  hospitals: boolean;
  fuel: boolean;
  police: boolean;
  fire: boolean;
  airports: boolean;
  comms: boolean;
  power: boolean;
}

export interface VisibleRoadNetworkLayers {
  roads: boolean;
  bridges: boolean;
  tunnels: boolean;
  railways: boolean;
  intersections: boolean;
  criticalEdges: boolean;
}

export type AnalysisMode = "preset" | "custom";

interface AppState {
  region: TargetRegion;
  setRegion: (r: TargetRegion) => void;

  /** Custom AO polygon drawn by the user. */
  customAoPolygon: Feature<Polygon> | null;
  setCustomAoPolygon: (p: Feature<Polygon> | null) => void;

  /** Single source of truth for all API bbox queries. */
  activeBbox: BBox | null;
  setActiveBbox: (b: BBox | null) => void;

  analysisMode: AnalysisMode;
  setAnalysisMode: (m: AnalysisMode) => void;

  /** Monotonic counter — incremented to trigger a new analysis run. */
  analysisVersion: number;
  triggerAnalysis: () => void;

  layers: VisibleLayers;
  toggleLayer: (l: LayerId) => void;
  satelliteLayers: VisibleSatelliteLayers;
  toggleSatelliteLayer: (l: keyof VisibleSatelliteLayers) => void;
  maritimeLayers: VisibleMaritimeLayers;
  toggleMaritimeLayer: (l: keyof VisibleMaritimeLayers) => void;
  facilityLayers: VisibleFacilityLayers;
  toggleFacilityLayer: (l: keyof VisibleFacilityLayers) => void;
  roadNetworkLayers: VisibleRoadNetworkLayers;
  toggleRoadNetworkLayer: (l: keyof VisibleRoadNetworkLayers) => void;

  mapViewMode: MapViewMode;
  toggleMapViewMode: () => void;

  osm: Partial<Record<OsmLayerId, OsmFeatureCollection>>;
  setOsm: (l: OsmLayerId, fc: OsmFeatureCollection) => void;

  weather: WeatherAnalysis | null;
  setWeather: (w: WeatherAnalysis | null) => void;

  light: LightTableEntry[];
  setLight: (l: LightTableEntry[]) => void;

  vessels: AisVessel[];
  setVessels: (v: AisVessel[]) => void;

  satellite: SatelliteAnalysis | null;
  setSatellite: (s: SatelliteAnalysis | null) => void;

  population: PopulationAnalysis | null;
  setPopulation: (p: PopulationAnalysis | null) => void;
  mcoo: McooAnalysis | null;
  setMcoo: (m: McooAnalysis | null) => void;
  digiroad: DigiroadAnalysis | null;
  setDigiroad: (d: DigiroadAnalysis | null) => void;
  chokepoints: ChokepointAnalysis | null;
  setChokepoints: (ch: ChokepointAnalysis | null) => void;
  celltowers: CellTowerAnalysis | null;
  setCelltowers: (ct: CellTowerAnalysis | null) => void;

  scenarioPlayback: ScenarioPlayback | null;
  setScenarioPlayback: (playback: ScenarioPlayback | null) => void;

  /** Set of composite tower keys currently selected by the user. */
  selectedTowerKeys: Set<string>;
  toggleTowerSelection: (key: string) => void;
  clearTowerSelection: () => void;

  sources: DataSourceStatus[];
  setSources: (s: DataSourceStatus[]) => void;

  loading: boolean;
  setLoading: (b: boolean) => void;
}

export const useStore = create<AppState>((set) => ({
  region: "archipelago-sea",
  setRegion: (r) => set({ region: r }),

  customAoPolygon: null,
  setCustomAoPolygon: (p) => set({ customAoPolygon: p }),

  activeBbox: REGION_PRESETS["archipelago-sea"].bbox,
  setActiveBbox: (b) => set({ activeBbox: b }),

  analysisMode: "preset",
  setAnalysisMode: (m) => set({ analysisMode: m }),

  analysisVersion: 0,
  triggerAnalysis: () => set((s) => ({ analysisVersion: s.analysisVersion + 1 })),

  layers: {
    infrastructure: false,
    landuse: false,
    ais: false,
    satellites: false,
    population: false,
    mcoo: false,
    roadNetwork: false,
    celltowers: false,
    terrain3d: false,
    buildings: false,
  },
  toggleLayer: (l) =>
    set((s) => ({ layers: { ...s.layers, [l]: !s.layers[l] } })),
  satelliteLayers: {
    path: false,
    trajectory: false,
  },
  toggleSatelliteLayer: (l) =>
    set((s) => ({ satelliteLayers: { ...s.satelliteLayers, [l]: !s.satelliteLayers[l] } })),
  maritimeLayers: {
    path: false,
    trajectory: false,
  },
  toggleMaritimeLayer: (l) =>
    set((s) => ({ maritimeLayers: { ...s.maritimeLayers, [l]: !s.maritimeLayers[l] } })),
  facilityLayers: {
    hospitals: false,
    fuel: false,
    police: false,
    fire: false,
    airports: false,
    comms: false,
    power: false,
  },
  toggleFacilityLayer: (l) =>
    set((s) => ({ facilityLayers: { ...s.facilityLayers, [l]: !s.facilityLayers[l] } })),
  roadNetworkLayers: {
    roads: false,
    bridges: false,
    tunnels: false,
    railways: false,
    intersections: false,
    criticalEdges: false,
  },
  toggleRoadNetworkLayer: (l) =>
    set((s) => ({ roadNetworkLayers: { ...s.roadNetworkLayers, [l]: !s.roadNetworkLayers[l] } })),

  mapViewMode: "classic" as MapViewMode,
  toggleMapViewMode: () =>
    set((s) => {
      const enteringTerrain = s.mapViewMode === "classic";
      return {
        mapViewMode: enteringTerrain ? "terrain" : "classic" as MapViewMode,
        layers: enteringTerrain ? { ...s.layers, buildings: true } : s.layers,
      };
    }),

  osm: {},
  setOsm: (l, fc) => set((s) => ({ osm: { ...s.osm, [l]: fc } })),

  weather: null,
  setWeather: (w) => set({ weather: w }),

  light: [],
  setLight: (l) => set({ light: l }),

  vessels: [],
  setVessels: (v) => set({ vessels: v }),

  satellite: null,
  setSatellite: (s) => set({ satellite: s }),

  population: null,
  setPopulation: (p) => set({ population: p }),
  mcoo: null,
  setMcoo: (m) => set({ mcoo: m }),
  digiroad: null,
  setDigiroad: (d) => set({ digiroad: d }),
  chokepoints: null,
  setChokepoints: (ch) => set({ chokepoints: ch }),
  celltowers: null,
  setCelltowers: (ct) => set({ celltowers: ct }),

  scenarioPlayback: null,
  setScenarioPlayback: (playback) => set({ scenarioPlayback: playback }),

  selectedTowerKeys: new Set<string>(),
  toggleTowerSelection: (key) =>
    set((s) => {
      const next = new Set(s.selectedTowerKeys);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return { selectedTowerKeys: next };
    }),
  clearTowerSelection: () => set({ selectedTowerKeys: new Set<string>() }),

  sources: [],
  setSources: (s) => set({ sources: s }),

  loading: false,
  setLoading: (b) => set({ loading: b }),
}));

export { REGION_PRESETS };
