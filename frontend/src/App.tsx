import { useEffect, useRef, useState } from "react";
import { MapView } from "./components/MapView";
import { LeftSidebar } from "./components/LeftSidebar";
import { RightSidebar } from "./components/RightSidebar";
import { MissionChat } from "./components/MissionChat";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { api } from "./api";
import { useStore, REGION_PRESETS } from "./store";
import type { TargetRegion } from "@ipb/shared";

function errMsg(e: unknown): string {
  if (e instanceof DOMException && e.name === "AbortError") return "";
  if (e instanceof Error) return e.message;
  return "Unknown error";
}

export function App() {
  const [chatOpen, setChatOpen] = useState(false);
  const [mobileSidebar, setMobileSidebar] = useState<"left" | "right" | null>(null);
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
  const setError = useStore((s) => s.setError);
  const clearError = useStore((s) => s.clearError);
  const clearAllErrors = useStore((s) => s.clearAllErrors);
  const setLayerLoading = useStore((s) => s.setLayerLoading);
  const layerFlags = useStore((s) => s.layers);
  const layerFlagsRef = useRef(layerFlags);
  layerFlagsRef.current = layerFlags;
  const osm = useStore((s) => s.osm);
  const osmRef = useRef(osm);
  osmRef.current = osm;
  const aisEnabled = layerFlags.ais;
  const flightsEnabled = layerFlags.flights;
  const setFlights = useStore((s) => s.setFlights);
  const setFlightCreditsRemaining = useStore((s) => s.setFlightCreditsRemaining);

  // ── Data fetching: triggers on analysisVersion change ──────────
  useEffect(() => {
    if (!activeBbox) return;
    const bbox = activeBbox;
    const controller = new AbortController();
    const { signal } = controller;

    clearAllErrors();

    async function load() {
      setLoading(true);
      const flags = layerFlagsRef.current;
      const allPromises: Promise<void>[] = [];

      // Only fetch OSM sub-layers that are actually enabled.
      // Infrastructure/landuse/waterways are toggled layers; roads/bridges/tunnels are sub-layers of roadNetwork.
      const osmLayers: ("roads" | "bridges" | "tunnels" | "infrastructure" | "landuse" | "waterways")[] = [];
      if (flags.infrastructure) osmLayers.push("infrastructure");
      if (flags.landuse) osmLayers.push("landuse");
      if (flags.waterways) osmLayers.push("waterways");
      // Roads/bridges/tunnels needed for road network (chokepoints always load alongside it)
      if (flags.roadNetwork) osmLayers.push("roads", "bridges", "tunnels");

      for (const layer of osmLayers) {
        const key = `osm-${layer}`;
        setLayerLoading(key, true);
        clearError(key);
        allPromises.push(
          api.osm(layer, bbox, signal).then(
            (fc) => { setOsm(layer, fc); setLayerLoading(key, false); },
            (e) => { const msg = errMsg(e); if (msg) setError(key, msg); setLayerLoading(key, false); },
          ),
        );
      }

      // All other data sources — only fetch if the layer is enabled (or always-on like weather/light).
      const tracked = <T,>(
        key: string,
        promise: Promise<T>,
        onSuccess: (v: T) => void,
      ): void => {
        setLayerLoading(key, true);
        clearError(key);
        allPromises.push(
          promise
            .then((v) => { onSuccess(v); })
            .catch((e) => {
              const msg = errMsg(e);
              if (msg) setError(key, msg);
            })
            .finally(() => { setLayerLoading(key, false); }),
        );
      };

      // Always fetch (always visible in panels)
      tracked("weather", api.weather(bbox, signal), (w) => setWeather(w));
      tracked("light", api.light(bbox, 5, signal), (r) => setLight(r.table));
      // Road network + chokepoints only if toggled on
      if (flags.roadNetwork) tracked("digiroad", api.digiroad(bbox, signal), (d) => setDigiroad(d));
      if (flags.roadNetwork) tracked("chokepoints", api.chokepoints(bbox, signal), (ch) => setChokepoints(ch));

      // Conditionally fetch based on layer toggle
      if (flags.ais) tracked("ais", api.ais(bbox, signal), (r) => setVessels(r.vessels));
      if (flags.satellites) tracked("satellite", api.satellite(bbox, 3, signal), (s) => setSatellite(s));
      if (flags.population) tracked("population", api.population(bbox, signal), (p) => setPopulation(p));
      if (flags.mcoo) tracked("mcoo", api.mcoo(bbox, undefined, signal), (m) => setMcoo(m));
      if (flags.celltowers) tracked("celltowers", api.celltowers(bbox, signal), (ct) => setCelltowers(ct));

      // Status also fires independently
      api.status(signal).then(
        (s) => setSources(s.sources),
        () => { /* ignore */ },
      );

      await Promise.allSettled(allPromises);
      setLoading(false);
    }

    load();

    const statusInterval = window.setInterval(async () => {
      try {
        const s = await api.status();
        setSources(s.sources);
      } catch {
        /* ignore */
      }
    }, 60_000);

    return () => {
      controller.abort();
      window.clearInterval(statusInterval);
    };
  }, [analysisVersion, activeBbox, setOsm, setWeather, setLight, setVessels, setSatellite, setPopulation, setMcoo, setDigiroad, setChokepoints, setCelltowers, setSources, setLoading, setError, clearError, clearAllErrors, setLayerLoading]);

  // ── OSM layer on-demand fetch: when a layer is toggled on after analysis ──
  useEffect(() => {
    if (!activeBbox) return;
    const current = osmRef.current;
    const toFetch: Array<"landuse" | "waterways" | "infrastructure"> = [];
    if (layerFlags.landuse && !current.landuse) toFetch.push("landuse");
    if (layerFlags.waterways && !current.waterways) toFetch.push("waterways");
    if (layerFlags.infrastructure && !current.infrastructure) toFetch.push("infrastructure");
    if (toFetch.length === 0) return;

    const controller = new AbortController();
    const { signal } = controller;
    for (const layer of toFetch) {
      const key = `osm-${layer}`;
      setLayerLoading(key, true);
      clearError(key);
      api.osm(layer, activeBbox, signal).then(
        (fc) => { setOsm(layer, fc); setLayerLoading(key, false); },
        (e) => { const msg = errMsg(e); if (msg) setError(key, msg); setLayerLoading(key, false); },
      );
    }
    return () => controller.abort();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerFlags.landuse, layerFlags.waterways, layerFlags.infrastructure, activeBbox]);

  // ── Non-OSM layer on-demand fetch: when a layer is toggled on after analysis ──
  useEffect(() => {
    if (!activeBbox) return;
    const st = useStore.getState();
    const controller = new AbortController();
    const { signal } = controller;
    let any = false;

    if (layerFlags.celltowers && !st.celltowers) {
      any = true;
      setLayerLoading("celltowers", true); clearError("celltowers");
      api.celltowers(activeBbox, signal).then(
        (ct) => { setCelltowers(ct); setLayerLoading("celltowers", false); },
        (e) => { const msg = errMsg(e); if (msg) setError("celltowers", msg); setLayerLoading("celltowers", false); },
      );
    }
    if (layerFlags.population && !st.population) {
      any = true;
      setLayerLoading("population", true); clearError("population");
      api.population(activeBbox, signal).then(
        (p) => { setPopulation(p); setLayerLoading("population", false); },
        (e) => { const msg = errMsg(e); if (msg) setError("population", msg); setLayerLoading("population", false); },
      );
    }
    if (layerFlags.satellites && !st.satellite) {
      any = true;
      setLayerLoading("satellite", true); clearError("satellite");
      api.satellite(activeBbox, 3, signal).then(
        (s) => { setSatellite(s); setLayerLoading("satellite", false); },
        (e) => { const msg = errMsg(e); if (msg) setError("satellite", msg); setLayerLoading("satellite", false); },
      );
    }
    if (layerFlags.mcoo && !st.mcoo) {
      any = true;
      setLayerLoading("mcoo", true); clearError("mcoo");
      api.mcoo(activeBbox, undefined, signal).then(
        (m) => { setMcoo(m); setLayerLoading("mcoo", false); },
        (e) => { const msg = errMsg(e); if (msg) setError("mcoo", msg); setLayerLoading("mcoo", false); },
      );
    }
    if (layerFlags.roadNetwork && !st.digiroad) {
      any = true;
      setLayerLoading("digiroad", true); clearError("digiroad");
      api.digiroad(activeBbox, signal).then(
        (d) => { setDigiroad(d); setLayerLoading("digiroad", false); },
        (e) => { const msg = errMsg(e); if (msg) setError("digiroad", msg); setLayerLoading("digiroad", false); },
      );
      setLayerLoading("chokepoints", true); clearError("chokepoints");
      api.chokepoints(activeBbox, signal).then(
        (ch) => { setChokepoints(ch); setLayerLoading("chokepoints", false); },
        (e) => { const msg = errMsg(e); if (msg) setError("chokepoints", msg); setLayerLoading("chokepoints", false); },
      );
    }

    if (!any) return;
    return () => controller.abort();
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [layerFlags.celltowers, layerFlags.population, layerFlags.satellites, layerFlags.mcoo, layerFlags.roadNetwork, activeBbox]);

  // ── AIS polling: only when layer is enabled ──────────────────
  const activeBboxRef = useRef(activeBbox);
  activeBboxRef.current = activeBbox;

  useEffect(() => {
    if (!aisEnabled || !activeBboxRef.current) return;
    // Fetch immediately when toggled on
    const fetchAis = async () => {
      if (!activeBboxRef.current) return;
      try {
        const r = await api.ais(activeBboxRef.current);
        setVessels(r.vessels);
      } catch {
        /* ignore polling errors */
      }
    };
    fetchAis();
    const interval = window.setInterval(fetchAis, 15_000);
    return () => window.clearInterval(interval);
  }, [aisEnabled, setVessels]);

  // ── Flight polling: only when layer is enabled, 60s interval ──
  useEffect(() => {
    if (!flightsEnabled || !activeBboxRef.current) return;
    const fetchFlights = async () => {
      if (!activeBboxRef.current) return;
      try {
        const r = await api.flights(activeBboxRef.current);
        setFlights(r.flights);
        setFlightCreditsRemaining(r.creditsRemaining);
      } catch {
        /* ignore polling errors */
      }
    };
    fetchFlights();
    const interval = window.setInterval(fetchFlights, 60_000);
    return () => window.clearInterval(interval);
  }, [flightsEnabled, setFlights, setFlightCreditsRemaining]);

  return (
    <ErrorBoundary>
      <div className={`app${mobileSidebar ? ` mobile-show-${mobileSidebar}` : ""}`}>
        <Header
          onOpenChat={() => { setChatOpen(true); setMobileSidebar(null); }}
          mobileSidebar={mobileSidebar}
          onToggleMobileSidebar={setMobileSidebar}
        />
        <LeftSidebar />
        <MapView />
        <RightSidebar />
        {mobileSidebar && (
          <div className="mobile-backdrop" onClick={() => setMobileSidebar(null)} role="presentation" />
        )}
        <div className="mission-chat-drawer" hidden={!chatOpen}>
          <MissionChat onClose={() => setChatOpen(false)} />
        </div>
      </div>
    </ErrorBoundary>
  );
}

function Header({ onOpenChat, mobileSidebar, onToggleMobileSidebar }: {
  onOpenChat: () => void;
  mobileSidebar: "left" | "right" | null;
  onToggleMobileSidebar: (v: "left" | "right" | null) => void;
}) {
  const region = useStore((s) => s.region);
  const setRegion = useStore((s) => s.setRegion);
  const setActiveBbox = useStore((s) => s.setActiveBbox);
  const setAnalysisMode = useStore((s) => s.setAnalysisMode);
  const setCustomAoPolygon = useStore((s) => s.setCustomAoPolygon);
  const triggerAnalysis = useStore((s) => s.triggerAnalysis);
  const loading = useStore((s) => s.loading);
  const analysisMode = useStore((s) => s.analysisMode);
  const mapViewMode = useStore((s) => s.mapViewMode);
  const toggleMapViewMode = useStore((s) => s.toggleMapViewMode);

  function selectPreset(id: TargetRegion) {
    const preset = REGION_PRESETS[id];
    setRegion(id);
    setActiveBbox(preset.bbox);
    triggerAnalysis();
  }

  return (
    <header className="header">
      <button
        className="mobile-toggle"
        type="button"
        onClick={() => onToggleMobileSidebar(mobileSidebar === "left" ? null : "left")}
        aria-label="Toggle layers"
      >
        ☰
      </button>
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
        {(() => {
          const flags: Record<string, string> = { Finland: "🇫🇮", Estonia: "🇪🇪", Sweden: "🇸🇪", Russia: "🇷🇺", Ukraine: "🇺🇦" };
          const byCountry = new Map<string, typeof REGION_PRESETS[TargetRegion][]>();
          for (const p of Object.values(REGION_PRESETS)) {
            const list = byCountry.get(p.country) ?? [];
            list.push(p);
            byCountry.set(p.country, list);
          }
          return Array.from(byCountry.entries()).map(([country, presets]) => (
            <optgroup key={country} label={`${flags[country] ?? "🌍"} ${country}`}>
              {presets.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </optgroup>
          ));
        })()}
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
      <button
        className="mobile-toggle"
        type="button"
        onClick={() => onToggleMobileSidebar(mobileSidebar === "right" ? null : "right")}
        aria-label="Toggle intel panels"
      >
        📊
      </button>
    </header>
  );
}
