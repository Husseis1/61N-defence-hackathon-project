import { create } from "zustand";
import type {
  AisVessel,
  DataSourceStatus,
  LightTableEntry,
  OsmFeatureCollection,
  PopulationAnalysis,
  SatelliteAnalysis,
  TargetRegion,
  WeatherAnalysis,
} from "@ipb/shared";
import { REGION_PRESETS } from "@ipb/shared";

export type LayerId =
  | "roads"
  | "bridges"
  | "infrastructure"
  | "landuse"
  | "ais"
  | "satellites"
  | "population"
  | "terrain3d";

export interface VisibleLayers {
  roads: boolean;
  bridges: boolean;
  infrastructure: boolean;
  landuse: boolean;
  ais: boolean;
  satellites: boolean;
  population: boolean;
  terrain3d: boolean;
}

interface AppState {
  region: TargetRegion;
  setRegion: (r: TargetRegion) => void;

  layers: VisibleLayers;
  toggleLayer: (l: LayerId) => void;

  osm: Partial<Record<LayerId, OsmFeatureCollection>>;
  setOsm: (l: LayerId, fc: OsmFeatureCollection) => void;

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

  sources: DataSourceStatus[];
  setSources: (s: DataSourceStatus[]) => void;

  loading: boolean;
  setLoading: (b: boolean) => void;
}

export const useStore = create<AppState>((set) => ({
  region: "archipelago-sea",
  setRegion: (r) => set({ region: r }),

  layers: {
    roads: true,
    bridges: true,
    infrastructure: true,
    landuse: false,
    ais: true,
    satellites: true,
    population: true,
    terrain3d: false,
  },
  toggleLayer: (l) =>
    set((s) => ({ layers: { ...s.layers, [l]: !s.layers[l] } })),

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

  sources: [],
  setSources: (s) => set({ sources: s }),

  loading: false,
  setLoading: (b) => set({ loading: b }),
}));

export { REGION_PRESETS };
