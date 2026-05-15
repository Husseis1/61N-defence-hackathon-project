import { useEffect } from "react";
import { MapView } from "./components/MapView";
import { LeftSidebar } from "./components/LeftSidebar";
import { RightSidebar } from "./components/RightSidebar";
import { api } from "./api";
import { useStore, REGION_PRESETS } from "./store";

export function App() {
  const region = useStore((s) => s.region);
  const setOsm = useStore((s) => s.setOsm);
  const setWeather = useStore((s) => s.setWeather);
  const setLight = useStore((s) => s.setLight);
  const setVessels = useStore((s) => s.setVessels);
  const setSatellite = useStore((s) => s.setSatellite);
  const setPopulation = useStore((s) => s.setPopulation);
  const setSources = useStore((s) => s.setSources);
  const setLoading = useStore((s) => s.setLoading);

  useEffect(() => {
    const preset = REGION_PRESETS[region];
    let cancelled = false;

    async function load() {
      setLoading(true);
      const bbox = preset.bbox;

      // Fetch all sources in parallel; let individual failures degrade gracefully.
      const guard = <T,>(fn: (v: T) => void) => (v: T) => {
        if (!cancelled) fn(v);
      };
      const tasks: Promise<void>[] = [
        api.osm("roads", bbox).then(guard((fc) => setOsm("roads", fc))).catch(() => {}),
        api.osm("bridges", bbox).then(guard((fc) => setOsm("bridges", fc))).catch(() => {}),
        api.osm("infrastructure", bbox).then(guard((fc) => setOsm("infrastructure", fc))).catch(() => {}),
        api.osm("landuse", bbox).then(guard((fc) => setOsm("landuse", fc))).catch(() => {}),
        api.weather(bbox).then(guard((w) => setWeather(w))).catch(() => setWeather(null)),
        api.light(bbox).then(guard((r) => setLight(r.table))).catch(() => {}),
        api.ais(bbox).then(guard((r) => setVessels(r.vessels))).catch(() => {}),
        api.satellite(bbox).then(guard((s) => setSatellite(s))).catch(() => setSatellite(null)),
        api.population(bbox).then(guard((p) => setPopulation(p))).catch(() => setPopulation(null)),
      ];
      await Promise.allSettled(tasks);

      // Refresh source status last.
      try {
        const s = await api.status();
        if (!cancelled) setSources(s.sources);
      } catch {
        /* ignore */
      }
      if (!cancelled) setLoading(false);
    }

    load();

    // Re-poll AIS every 15s while the region is active.
    const aisInterval = window.setInterval(async () => {
      try {
        const r = await api.ais(preset.bbox);
        if (!cancelled) setVessels(r.vessels);
      } catch {
        /* ignore */
      }
    }, 15_000);

    // Refresh source status periodically so the transparency panel stays live.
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
  }, [region, setOsm, setWeather, setLight, setVessels, setSatellite, setPopulation, setSources, setLoading]);

  return (
    <div className="app">
      <Header />
      <LeftSidebar />
      <MapView />
      <RightSidebar />
    </div>
  );
}

function Header() {
  const region = useStore((s) => s.region);
  const setRegion = useStore((s) => s.setRegion);
  const loading = useStore((s) => s.loading);
  return (
    <header className="header">
      <h1>IPB Automation</h1>
      <span className="subtitle">61N Defence Hackathon · open-source operational picture</span>
      {loading && <span className="subtitle" style={{ color: "var(--accent)" }}>loading…</span>}
      <select
        className="region-select"
        value={region}
        onChange={(e) => setRegion(e.target.value as typeof region)}
      >
        {Object.values(REGION_PRESETS).map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </header>
  );
}
