import { useState } from "react";
import { useStore, REGION_PRESETS } from "../store";
import type { LayerId } from "../store";
import * as turf from "@turf/turf";

const LAYERS: { id: LayerId; label: string; group: string }[] = [
  { id: "roads", label: "Roads", group: "Infrastructure" },
  { id: "bridges", label: "Bridges (chokepoints)", group: "Infrastructure" },
  { id: "tunnels", label: "Tunnels (OSM highway)", group: "Infrastructure" },
  { id: "infrastructure", label: "Key facilities", group: "Infrastructure" },
  { id: "digiroad", label: "Digiroad (FI roads)", group: "Infrastructure" },
  { id: "chokepoints", label: "Chokepoints (centrality)", group: "Infrastructure" },
  { id: "celltowers", label: "Cell towers", group: "Telecom" },
  { id: "landuse", label: "Land use / cover", group: "Terrain" },
  { id: "buildings", label: "Basemap buildings (3D)", group: "Terrain" },
  { id: "ais", label: "Maritime (AIS live)", group: "Maritime" },
  { id: "satellites", label: "Satellite overpasses", group: "Space" },
  { id: "population", label: "Population density", group: "Demographics" },
  { id: "mcoo", label: "MCOO (GO/SLOW/NO-GO)", group: "Mobility" },
  { id: "terrain3d", label: "Strong terrain (2× exaggeration)", group: "Terrain" },
];

export function LeftSidebar() {
  const layers = useStore((s) => s.layers);
  const toggleLayer = useStore((s) => s.toggleLayer);
  const satelliteLayers = useStore((s) => s.satelliteLayers);
  const toggleSatelliteLayer = useStore((s) => s.toggleSatelliteLayer);
  const maritimeLayers = useStore((s) => s.maritimeLayers);
  const toggleMaritimeLayer = useStore((s) => s.toggleMaritimeLayer);
  const facilityLayers = useStore((s) => s.facilityLayers);
  const toggleFacilityLayer = useStore((s) => s.toggleFacilityLayer);
  const mapSources = useStore((s) => s.mapSources);
  const toggleMapSource = useStore((s) => s.toggleMapSource);
  const osm = useStore((s) => s.osm);
  const vessels = useStore((s) => s.vessels);
  const satellite = useStore((s) => s.satellite);
  const population = useStore((s) => s.population);
  const mcoo = useStore((s) => s.mcoo);
  const digiroad = useStore((s) => s.digiroad);
  const chokepoints = useStore((s) => s.chokepoints);
  const analysisMode = useStore((s) => s.analysisMode);
  const customAoPolygon = useStore((s) => s.customAoPolygon);
  const triggerAnalysis = useStore((s) => s.triggerAnalysis);
  const loading = useStore((s) => s.loading);
  const region = useStore((s) => s.region);
  const mapViewMode = useStore((s) => s.mapViewMode);

  const [facilityOpen, setFacilityOpen] = useState(false);
  const [maritimeOpen, setMaritimeOpen] = useState(false);
  const [satelliteOpen, setSatelliteOpen] = useState(false);

  const groups = Array.from(new Set(LAYERS.map((l) => l.group)));

  // Compute custom AO area
  const aoAreaKm2 = customAoPolygon ? Math.round(turf.area(customAoPolygon) / 1e6) : null;

  return (
    <aside className="sidebar left">
      {/* AO info + Analyze button */}
      <div className="panel">
        <h2>Area of Operations</h2>
        {analysisMode === "preset" ? (
          <div style={{ fontSize: 12 }}>
            <div style={{ fontWeight: 600, marginBottom: 4 }}>
              {REGION_PRESETS[region].name}
            </div>
            <div style={{ color: "var(--text-dim)", fontSize: 11 }}>
              {REGION_PRESETS[region].description}
            </div>
          </div>
        ) : (
          <div style={{ fontSize: 12 }}>
            <div style={{ fontWeight: 600, marginBottom: 4, color: "var(--accent-2)" }}>
              Custom AO
            </div>
            {aoAreaKm2 != null && (
              <div style={{ color: "var(--text-dim)", fontSize: 11 }}>
                Area: ~{aoAreaKm2.toLocaleString()} km²
              </div>
            )}
          </div>
        )}
        {customAoPolygon && (
          <button
            className="analyze-btn"
            disabled={loading}
            onClick={() => triggerAnalysis()}
          >
            {loading ? "Analyzing…" : "⚡ Analyze AO"}
          </button>
        )}
        {!customAoPolygon && analysisMode === "preset" && (
          <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 6 }}>
            Draw a polygon on the map to define a custom AO
          </div>
        )}
      </div>
      <div className="panel">
        <h2>Layers</h2>
        {groups.map((group) => (
          <div key={group} style={{ marginBottom: 8 }}>
            <div
              style={{
                fontSize: 10,
                color: "var(--text-dim)",
                textTransform: "uppercase",
                letterSpacing: "0.08em",
                marginBottom: 4,
              }}
            >
              {group}
            </div>
            {LAYERS.filter((l) => l.group === group).map((l) => (
              <div key={l.id}>
                <label className="layer-toggle">
                  <input
                    type="checkbox"
                    checked={layers[l.id]}
                    onChange={() => toggleLayer(l.id)}
                    disabled={l.id === "terrain3d" && mapViewMode !== "terrain"}
                    title={
                      l.id === "terrain3d" && mapViewMode !== "terrain"
                        ? "Switch to header “3D terrain” to use stronger DEM exaggeration"
                        : l.id === "buildings"
                          ? "OpenFreeMap 3D blocks from OSM; zoom to ~street level (≈13+) to see them clearly"
                          : undefined
                    }
                  />
                  <span>{l.label}</span>
                </label>
                {l.id === "infrastructure" && (
                  <div className="accordion">
                    <button
                      className="accordion-header"
                      onClick={() => setFacilityOpen((o) => !o)}
                      disabled={!layers.infrastructure}
                    >
                      <span className={`accordion-arrow ${facilityOpen ? "open" : ""}`}>&#9656;</span>
                      <span>Sub-layers</span>
                    </button>
                    {facilityOpen && (
                      <div className="accordion-body">
                        {([
                          ["hospitals", "🏥 Hospitals & clinics"],
                          ["fuel", "⛽ Fuel stations"],
                          ["police", "🚔 Police stations"],
                          ["fire", "🚒 Fire stations"],
                          ["airports", "✈️ Airports"],
                          ["comms", "📡 Comms towers"],
                          ["power", "⚡ Power & electricity"],
                        ] as const).map(([key, label]) => (
                          <label key={key} className="layer-toggle sublayer-toggle">
                            <input
                              type="checkbox"
                              checked={facilityLayers[key]}
                              onChange={() => toggleFacilityLayer(key)}
                              disabled={!layers.infrastructure}
                            />
                            <span>{label}</span>
                          </label>
                        ))}
                      </div>
                    )}
                  </div>
                )}
                {l.id === "satellites" && (
                  <div className="accordion">
                    <button
                      className="accordion-header"
                      onClick={() => setSatelliteOpen((o) => !o)}
                      disabled={!layers.satellites}
                    >
                      <span className={`accordion-arrow ${satelliteOpen ? "open" : ""}`}>&#9656;</span>
                      <span>Sub-layers</span>
                    </button>
                    {satelliteOpen && (
                      <div className="accordion-body">
                        <label className="layer-toggle sublayer-toggle">
                          <input
                            type="checkbox"
                            checked={satelliteLayers.path}
                            onChange={() => toggleSatelliteLayer("path")}
                            disabled={!layers.satellites}
                          />
                          <span>🛤️ Orbital path</span>
                        </label>
                        <label className="layer-toggle sublayer-toggle">
                          <input
                            type="checkbox"
                            checked={satelliteLayers.trajectory}
                            onChange={() => toggleSatelliteLayer("trajectory")}
                            disabled={!layers.satellites}
                          />
                          <span>📐 Projected trajectory</span>
                        </label>
                      </div>
                    )}
                  </div>
                )}
                {l.id === "ais" && (
                  <div className="accordion">
                    <button
                      className="accordion-header"
                      onClick={() => setMaritimeOpen((o) => !o)}
                      disabled={!layers.ais}
                    >
                      <span className={`accordion-arrow ${maritimeOpen ? "open" : ""}`}>&#9656;</span>
                      <span>Sub-layers</span>
                    </button>
                    {maritimeOpen && (
                      <div className="accordion-body">
                        <label className="layer-toggle sublayer-toggle">
                          <input
                            type="checkbox"
                            checked={maritimeLayers.path}
                            onChange={() => toggleMaritimeLayer("path")}
                            disabled={!layers.ais}
                          />
                          <span>🚢 Vessel path</span>
                        </label>
                        <label className="layer-toggle sublayer-toggle">
                          <input
                            type="checkbox"
                            checked={maritimeLayers.trajectory}
                            onChange={() => toggleMaritimeLayer("trajectory")}
                            disabled={!layers.ais}
                          />
                          <span>📐 Projected trajectory</span>
                        </label>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="panel">
        <h2>Map Data Sources</h2>
        <div className="source-toggle-group">
          <span>Roads</span>
          <label className="layer-toggle sublayer-toggle">
            <input
              type="checkbox"
              checked={mapSources.osmRoads}
              onChange={() => toggleMapSource("osmRoads")}
              disabled={!layers.roads}
            />
            <span>OpenStreetMap</span>
          </label>
          <label className="layer-toggle sublayer-toggle">
            <input
              type="checkbox"
              checked={mapSources.analysisRoads}
              onChange={() => toggleMapSource("analysisRoads")}
              disabled={!layers.digiroad}
            />
            <span>Road analysis ({digiroad?.source ?? "MML / OSM fallback"})</span>
          </label>
        </div>
        <div className="source-toggle-group">
          <span>Bridges</span>
          <label className="layer-toggle sublayer-toggle">
            <input
              type="checkbox"
              checked={mapSources.osmBridges}
              onChange={() => toggleMapSource("osmBridges")}
              disabled={!layers.bridges}
            />
            <span>OpenStreetMap geometry</span>
          </label>
          <label className="layer-toggle sublayer-toggle">
            <input
              type="checkbox"
              checked={mapSources.analysisBridges}
              onChange={() => toggleMapSource("analysisBridges")}
              disabled={!layers.digiroad}
            />
            <span>Bridge details ({digiroad?.source ?? "OSM bridge tags"})</span>
          </label>
        </div>
        <div className="source-toggle-group">
          <span>Tunnels</span>
          <label className="layer-toggle sublayer-toggle">
            <input
              type="checkbox"
              checked={mapSources.osmTunnels}
              onChange={() => toggleMapSource("osmTunnels")}
              disabled={!layers.tunnels}
            />
            <span>OpenStreetMap geometry</span>
          </label>
        </div>
      </div>

      <div className="panel">
        <h2>Dashboard</h2>
        <div className="stat">
          <span className="label">Roads loaded</span>
          <span className="value">{osm.roads?.meta.elementCount ?? "—"}</span>
        </div>
        <div className="stat">
          <span className="label">Bridges</span>
          <span className="value">{osm.bridges?.meta.elementCount ?? "—"}</span>
        </div>
        <div className="stat">
          <span className="label">Tunnels</span>
          <span className="value">{osm.tunnels?.meta.elementCount ?? "—"}</span>
        </div>
        <div className="stat">
          <span className="label">Key facilities</span>
          <span className="value">{osm.infrastructure?.meta.elementCount ?? "—"}</span>
        </div>
        <div className="stat">
          <span className="label">Vessels (live AIS)</span>
          <span className="value">{vessels.length}</span>
        </div>
        <div className="stat">
          <span className="label">Satellite passes</span>
          <span className="value">{satellite?.passes.length ?? "—"}</span>
        </div>
        <div className="stat">
          <span className="label">Population (est.)</span>
          <span className="value">{population?.totalPopulation.toLocaleString() ?? "—"}</span>
        </div>
        <div className="stat">
          <span className="label">MCOO cells</span>
          <span className="value">{mcoo?.totalCells ?? "—"}</span>
        </div>
        {digiroad && digiroad.segments.length > 0 && (
          <>
            <div className="stat">
              <span className="label">Digiroad segments</span>
              <span className="value">{digiroad.segments.length.toLocaleString()}</span>
            </div>
            <div className="stat">
              <span className="label">Road network</span>
              <span className="value">{digiroad.totalRoadKm} km</span>
            </div>
            <div className="stat">
              <span className="label">Digiroad bridges</span>
              <span className="value">{digiroad.bridges.length}</span>
            </div>
          </>
        )}
        {chokepoints && chokepoints.nodes.length > 0 && (
          <div className="stat">
            <span className="label">Chokepoints detected</span>
            <span className="value">{chokepoints.nodes.length}</span>
          </div>
        )}
      </div>

      <LightPanel />
    </aside>
  );
}

function LightPanel() {
  const light = useStore((s) => s.light);
  if (light.length === 0) return null;
  return (
    <div className="panel">
      <h2>Light &amp; Illumination</h2>
      {light.slice(0, 3).map((e) => (
        <div key={e.date} style={{ fontSize: 11, padding: "4px 0", borderBottom: "1px dashed var(--border)" }}>
          <div style={{ fontWeight: 600 }}>{e.date}</div>
          <div style={{ color: "var(--text-dim)" }}>
            ☀ {formatTime(e.sunrise)} – {formatTime(e.sunset)}
          </div>
          <div style={{ color: "var(--text-dim)" }}>
            ☾ {(e.moonIllumination * 100).toFixed(0)}% illum
          </div>
        </div>
      ))}
    </div>
  );
}

function formatTime(iso: string): string {
  if (!iso) return "—";
  try {
    return new Date(iso).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch {
    return "—";
  }
}
