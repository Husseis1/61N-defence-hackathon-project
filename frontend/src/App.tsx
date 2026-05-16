import { useEffect, useState } from "react";
import { MapView } from "./components/MapView";
import { LeftSidebar } from "./components/LeftSidebar";
import { RightSidebar } from "./components/RightSidebar";
import { MissionChat } from "./components/MissionChat";
import { api } from "./api";
import { useStore, REGION_PRESETS } from "./store";
import type { TargetRegion } from "@ipb/shared";

export function App() {
  const [chatOpen, setChatOpen] = useState(false);
  const activeBbox = useStore((s) => s.activeBbox);
  const analysisVersion = useStore((s) => s.analysisVersion);
  const setOsm = useStore((s) => s.setOsm);
  const setWeather = useStore((s) => s.setWeather);
  const setLight = useStore((s) => s.setLight);
  const setVessels = useStore((s) => s.setVessels);
  const setSatellite = useStore((s) => s.setSatellite);
  const setPopulation = useStore((s) => s.setPopulation);
  const setMcoo = useStore((s) => s.setMcoo);
  const setDigiroad = useStore((s) => s.setDigiroad);
  const setChokepoints = useStore((s) => s.setChokepoints);
  const setCelltowers = useStore((s) => s.setCelltowers);
  const setSources = useStore((s) => s.setSources);
  const setLoading = useStore((s) => s.setLoading);

  // ── Data fetching: triggers on analysisVersion change ──────────
  useEffect(() => {
    if (!activeBbox) return;
    const bbox = activeBbox;
    let cancelled = false;

    async function load() {
      setLoading(true);

      const guard = <T,>(fn: (v: T) => void) => (v: T) => {
        if (!cancelled) fn(v);
      };
      const osmTask = (async () => {
        for (const layer of ["roads", "bridges", "tunnels", "infrastructure", "landuse"] as const) {
          try {
            const fc = await api.osm(layer, bbox);
            if (!cancelled) setOsm(layer, fc);
          } catch {
            /* continue loading the remaining OSM layers */
          }
        }
      })();
      const tasks: Promise<void>[] = [
        osmTask,
        api.weather(bbox).then(guard((w) => setWeather(w))).catch(() => setWeather(null)),
        api.light(bbox).then(guard((r) => setLight(r.table))).catch(() => {}),
        api.ais(bbox).then(guard((r) => setVessels(r.vessels))).catch(() => {}),
        api.satellite(bbox).then(guard((s) => setSatellite(s))).catch(() => setSatellite(null)),
        api.population(bbox).then(guard((p) => setPopulation(p))).catch(() => setPopulation(null)),
        api.mcoo(bbox).then(guard((m) => setMcoo(m))).catch(() => setMcoo(null)),
        api.digiroad(bbox).then(guard((d) => setDigiroad(d))).catch(() => setDigiroad(null)),
        api.chokepoints(bbox).then(guard((ch) => setChokepoints(ch))).catch(() => setChokepoints(null)),
        api.celltowers(bbox).then(guard((ct) => setCelltowers(ct))).catch(() => setCelltowers(null)),
      ];
      await Promise.allSettled(tasks);

      try {
        const s = await api.status();
        if (!cancelled) setSources(s.sources);
      } catch {
        /* ignore */
      }
      if (!cancelled) setLoading(false);
    }

    load();

    // Re-poll AIS every 15s using the active bbox.
    const aisInterval = window.setInterval(async () => {
      try {
        const r = await api.ais(bbox);
        if (!cancelled) setVessels(r.vessels);
      } catch {
        /* ignore */
      }
    }, 15_000);

    const statusInterval = window.setInterval(async () => {
      try {
        const s = await api.status();
        if (!cancelled) setSources(s.sources);
      } catch {
        /* ignore */
      }
    }, 10_000);

    return () => {
      cancelled = true;
      window.clearInterval(aisInterval);
      window.clearInterval(statusInterval);
    };
  }, [analysisVersion, activeBbox, setOsm, setWeather, setLight, setVessels, setSatellite, setPopulation, setMcoo, setDigiroad, setChokepoints, setCelltowers, setSources, setLoading]);

  return (
    <div className="app">
      <Header onOpenChat={() => setChatOpen(true)} />
      <LeftSidebar />
      <MapView />
      <RightSidebar />
      <div className="mission-chat-drawer" hidden={!chatOpen}>
        <MissionChat onClose={() => setChatOpen(false)} />
      </div>
    </div>
  );
}

function Header({ onOpenChat }: { onOpenChat: () => void }) {
  const region = useStore((s) => s.region);
  const setRegion = useStore((s) => s.setRegion);
  const setActiveBbox = useStore((s) => s.setActiveBbox);
  const setAnalysisMode = useStore((s) => s.setAnalysisMode);
  const setCustomAoPolygon = useStore((s) => s.setCustomAoPolygon);
  const triggerAnalysis = useStore((s) => s.triggerAnalysis);
  const loading = useStore((s) => s.loading);
  const analysisMode = useStore((s) => s.analysisMode);
  const mapViewMode = useStore((s) => s.mapViewMode);
  const setMapViewMode = useStore((s) => s.setMapViewMode);

  function toggleMapViewMode() {
    setMapViewMode(mapViewMode === "classic" ? "terrain" : "classic");
  }

  function selectPreset(id: TargetRegion) {
    const preset = REGION_PRESETS[id];
    setRegion(id);
    setCustomAoPolygon(null);
    setActiveBbox(preset.bbox);
    setAnalysisMode("preset");
    triggerAnalysis();
  }

  return (
    <header className="header">
      <h1>IPB Automation</h1>
      <span className="subtitle">61N Defence Hackathon · open-source operational picture</span>
      {loading && <span className="subtitle" style={{ color: "var(--accent)" }}>loading…</span>}
      {analysisMode === "custom" && (
        <span className="subtitle" style={{ color: "var(--accent-2)" }}>Custom AO</span>
      )}
      <select
        className="region-select"
        value={analysisMode === "custom" ? "" : region}
        onChange={(e) => {
          if (e.target.value) selectPreset(e.target.value as TargetRegion);
        }}
      >
        {analysisMode === "custom" && <option value="">— Custom AO —</option>}
        {Object.values(REGION_PRESETS).map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
      <button
        className="map-mode-toggle"
        type="button"
        title={
          mapViewMode === "classic"
            ? "MapLibre 3D: terrain DEM + oblique view (OpenFreeMap)"
            : "Classic flat map (2D)"
        }
        onClick={toggleMapViewMode}
      >
        {mapViewMode === "classic" ? "3D terrain" : "Classic map"}
      </button>
      <button className="chat-launcher" type="button" onClick={onOpenChat}>
        Mission AI
      </button>
    </header>
  );
}
