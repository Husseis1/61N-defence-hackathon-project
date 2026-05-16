import { useState } from "react";
import { useStore, REGION_PRESETS } from "../store";
import type { LayerId, UnitAffiliation, UnitEchelon } from "../store";
import * as turf from "@turf/turf";
import { MilSymbol } from "./MilSymbol";
import {
  FINNISH_UNIT_TYPES,
  ECHELON_LABELS,
  AFFILIATION_COLOR,
  AFFILIATION_EMOJI,
  buildSidc,
} from "../data/finnishUnitTypes";

const LAYERS: { id: LayerId; label: string; group: string }[] = [
  { id: "infrastructure", label: "Key facilities", group: "Infrastructure" },
  { id: "roadNetwork", label: "Road network analysis", group: "Infrastructure" },
  { id: "celltowers", label: "Cell towers", group: "Telecom" },
  { id: "landuse", label: "Land use / cover", group: "Terrain" },
  { id: "waterways", label: "Waterways / rivers", group: "Terrain" },
  { id: "ais", label: "Maritime (AIS live)", group: "Maritime" },
  { id: "flights", label: "Flight tracker (OpenSky)", group: "Aviation" },
  { id: "satellites", label: "Satellite overpasses", group: "Space" },
  { id: "population", label: "Population density", group: "Demographics" },
  { id: "mcoo", label: "MCOO (GO/SLOW/NO-GO)", group: "Mobility" },
  { id: "terrain3d", label: "3D terrain (post-MVP)", group: "Terrain" },
];

/** Map a layer toggle ID to the corresponding store loading/error key */
function layerStoreKey(id: LayerId): string {
  if (id === "infrastructure") return "osm-infrastructure";
  if (id === "landuse") return "osm-landuse";
  if (id === "waterways") return "osm-waterways";
  if (id === "roadNetwork") return "digiroad";
  if (id === "satellites") return "satellite";
  return id;
}

export function LeftSidebar() {
  const layers = useStore((s) => s.layers);
  const toggleLayer = useStore((s) => s.toggleLayer);
  const satelliteLayers = useStore((s) => s.satelliteLayers);
  const toggleSatelliteLayer = useStore((s) => s.toggleSatelliteLayer);
  const maritimeLayers = useStore((s) => s.maritimeLayers);
  const toggleMaritimeLayer = useStore((s) => s.toggleMaritimeLayer);
  const facilityLayers = useStore((s) => s.facilityLayers);
  const toggleFacilityLayer = useStore((s) => s.toggleFacilityLayer);
  const roadNetworkLayers = useStore((s) => s.roadNetworkLayers);
  const toggleRoadNetworkLayer = useStore((s) => s.toggleRoadNetworkLayer);
  const osm = useStore((s) => s.osm);
  const vessels = useStore((s) => s.vessels);
  const flights = useStore((s) => s.flights);
  const flightCreditsRemaining = useStore((s) => s.flightCreditsRemaining);
  const satellite = useStore((s) => s.satellite);
  const population = useStore((s) => s.population);
  const mcoo = useStore((s) => s.mcoo);
  const digiroad = useStore((s) => s.digiroad);
  const chokepoints = useStore((s) => s.chokepoints);
  const analysisMode = useStore((s) => s.analysisMode);
  const setAnalysisMode = useStore((s) => s.setAnalysisMode);
  const setActiveBbox = useStore((s) => s.setActiveBbox);
  const setCustomAoPolygon = useStore((s) => s.setCustomAoPolygon);
  const customAoPolygon = useStore((s) => s.customAoPolygon);
  const triggerAnalysis = useStore((s) => s.triggerAnalysis);
  const loading = useStore((s) => s.loading);
  const region = useStore((s) => s.region);
  const layerLoading = useStore((s) => s.layerLoading);
  const errors = useStore((s) => s.errors);

  // ── Force Disposition state ────────────────────────────────────
  const units = useStore((s) => s.units);
  const unitsVisible = useStore((s) => s.unitsVisible);
  const unitPlacementPending = useStore((s) => s.unitPlacementPending);
  const addUnit = useStore((s) => s.addUnit);
  const removeUnit = useStore((s) => s.removeUnit);
  const clearUnits = useStore((s) => s.clearUnits);
  const toggleUnitsVisible = useStore((s) => s.toggleUnitsVisible);
  const setUnitPlacementPending = useStore((s) => s.setUnitPlacementPending);

  const [selectedAffiliation, setSelectedAffiliation] = useState<UnitAffiliation>("friendly");
  const [selectedUnitTypeKey, setSelectedUnitTypeKey] = useState("J");
  const [selectedEchelon, setSelectedEchelon] = useState<UnitEchelon>("company");
  const [unitLabel, setUnitLabel] = useState("");

  function handlePlaceUnit() {
    if (unitPlacementPending) {
      setUnitPlacementPending(null);
      return;
    }
    const unitType = FINNISH_UNIT_TYPES.find((t) => t.key === selectedUnitTypeKey);
    if (!unitType) return;
    const sidc = buildSidc(selectedAffiliation, unitType.functionId, selectedEchelon);
    setUnitPlacementPending({
      sidc,
      label: unitLabel.trim(),
      affiliation: selectedAffiliation,
      echelon: selectedEchelon,
      unitTypeKey: selectedUnitTypeKey,
    });
  }

  const [facilityOpen, setFacilityOpen] = useState(true);
  const [maritimeOpen, setMaritimeOpen] = useState(true);
  const [satelliteOpen, setSatelliteOpen] = useState(true);
  const [roadNetOpen, setRoadNetOpen] = useState(true);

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
            <div style={{ color: "#4ea1ff", fontSize: 10, marginTop: 2 }}>
              AOI: +10 km buffer around AO (IPB doctrine)
            </div>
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
        {analysisMode === "custom" && (
          <button
            className="analyze-btn"
            style={{ background: "transparent", border: "1px solid var(--border)", marginTop: 4, fontSize: 11 }}
            onClick={() => {
              setCustomAoPolygon(null);
              const preset = REGION_PRESETS[region];
              setActiveBbox(preset.bbox);
              setAnalysisMode("preset");
              triggerAnalysis();
            }}
          >
            ↩ Reset to preset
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
                    disabled={l.id === "terrain3d"}
                  />
                  <span>{l.label}</span>
                  {layers[l.id] && layerLoading[layerStoreKey(l.id)] && (
                    <span className="layer-spinner" aria-label="Loading" />
                  )}
                  {layers[l.id] && errors[layerStoreKey(l.id)] && (
                    <span className="layer-error-dot" title={errors[layerStoreKey(l.id)]} aria-label="Error" />
                  )}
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
                        <div className="sublayer-chips">
                          {([
                            ["hospitals", "🏥 Hospitals"],
                            ["fuel", "⛽ Fuel"],
                            ["police", "🚔 Police"],
                            ["fire", "🚒 Fire"],
                            ["airports", "✈️ Airports"],
                            ["comms", "📡 Comms"],
                            ["power", "⚡ Power"],
                            ["water", "💧 Water"],
                            ["military", "⚔️ Military"],
                          ] as const).map(([key, label]) => (
                            <button
                              key={key}
                              className={`sublayer-chip ${facilityLayers[key] ? "active" : ""}`}
                              onClick={() => toggleFacilityLayer(key)}
                              disabled={!layers.infrastructure}
                            >{label}</button>
                          ))}
                        </div>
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
                        <div className="sublayer-chips">
                          <button
                            className={`sublayer-chip ${satelliteLayers.path ? "active" : ""}`}
                            onClick={() => toggleSatelliteLayer("path")}
                            disabled={!layers.satellites}
                          >🛤️ Orbital path</button>
                          <button
                            className={`sublayer-chip ${satelliteLayers.trajectory ? "active" : ""}`}
                            onClick={() => toggleSatelliteLayer("trajectory")}
                            disabled={!layers.satellites}
                          >📐 Trajectory</button>
                        </div>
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
                        <div className="sublayer-chips">
                          <button
                            className={`sublayer-chip ${maritimeLayers.path ? "active" : ""}`}
                            onClick={() => toggleMaritimeLayer("path")}
                            disabled={!layers.ais}
                          >🚢 Vessel path</button>
                          <button
                            className={`sublayer-chip ${maritimeLayers.trajectory ? "active" : ""}`}
                            onClick={() => toggleMaritimeLayer("trajectory")}
                            disabled={!layers.ais}
                          >📐 Trajectory</button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
                {l.id === "ais" && layers.ais && (
                  <div
                    className="layer-count-hint"
                    style={{ color: vessels.length > 0 ? "var(--text-dim)" : "var(--warn)" }}
                  >
                    {vessels.length > 0
                      ? `${vessels.length} vessel${vessels.length !== 1 ? "s" : ""} tracked`
                      : "No vessels — AIS coverage limited in this region"}
                  </div>
                )}
                {l.id === "roadNetwork" && (
                  <div className="accordion">
                    <button
                      className="accordion-header"
                      onClick={() => setRoadNetOpen((o) => !o)}
                      disabled={!layers.roadNetwork}
                    >
                      <span className={`accordion-arrow ${roadNetOpen ? "open" : ""}`}>&#9656;</span>
                      <span>Sub-layers</span>
                    </button>
                    {roadNetOpen && (
                      <div className="accordion-body">
                        <div className="sublayer-chips">
                          {([
                            ["roads", "🛣️ Roads"],
                            ["bridges", "🌉 Bridges"],
                            ["tunnels", "🚇 Tunnels"],
                            ["railways", "🛤️ Railways"],
                            ["intersections", "🔀 Intersections"],
                            ["criticalEdges", "⚠️ Critical edges"],
                          ] as const).map(([key, label]) => (
                            <button
                              key={key}
                              className={`sublayer-chip ${roadNetworkLayers[key] ? "active" : ""}`}
                              onClick={() => toggleRoadNetworkLayer(key)}
                              disabled={!layers.roadNetwork}
                            >{label}</button>
                          ))}
                        </div>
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
        <h2>Dashboard</h2>
        <div className="stat">
          <span className="label">Key facilities</span>
          <span className="value">{osm.infrastructure?.meta.elementCount ?? "—"}</span>
        </div>
        <div className="stat">
          <span className="label">Vessels (live AIS)</span>
          <span className="value">{vessels.length}</span>
        </div>
        <div className="stat">
          <span className="label">Aircraft (live)</span>
          <span className="value">{flights.length || "—"}</span>
        </div>
        <div className="stat">
          <span className="label">Flight credits left</span>
          <span className="value">{flightCreditsRemaining}/400</span>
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
              <span className="label">Road segments</span>
              <span className="value">{digiroad.segments.length.toLocaleString()}</span>
            </div>
            <div className="stat">
              <span className="label">Road network</span>
              <span className="value">{digiroad.totalRoadKm} km</span>
            </div>
            <div className="stat">
              <span className="label">Bridges</span>
              <span className="value">{digiroad.bridges.length}</span>
            </div>
            {digiroad.tunnels?.length > 0 && (
              <div className="stat">
                <span className="label">Tunnels</span>
                <span className="value">{digiroad.tunnels.length}</span>
              </div>
            )}
            {digiroad.railSegments?.length > 0 && (
              <div className="stat">
                <span className="label">Rail segments</span>
                <span className="value">{digiroad.railSegments.length}</span>
              </div>
            )}
            {digiroad.railStations?.length > 0 && (
              <div className="stat">
                <span className="label">Rail stations</span>
                <span className="value">{digiroad.railStations.length}</span>
              </div>
            )}
          </>
        )}
        {chokepoints && chokepoints.nodes.length > 0 && (
          <div className="stat">
            <span className="label">Critical intersections</span>
            <span className="value">{chokepoints.nodes.length}</span>
          </div>
        )}
      </div>

      {/* ── Force Disposition ──────────────────────────────────── */}
      <div className="panel">
        <h2 style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <span>Force Disposition</span>
          <label style={{ display: "flex", alignItems: "center", gap: 4, fontWeight: 400, fontSize: 11 }}>
            <input type="checkbox" checked={unitsVisible} onChange={toggleUnitsVisible} />
            <span>Visible</span>
          </label>
        </h2>

        {/* Placement mode banner */}
        {unitPlacementPending && (
          <div className="unit-placement-banner">
            <span>
              {AFFILIATION_EMOJI[unitPlacementPending.affiliation]}&nbsp;
              Click map to place&nbsp;
              <b>{FINNISH_UNIT_TYPES.find((t) => t.key === unitPlacementPending.unitTypeKey)?.finnishName ?? unitPlacementPending.unitTypeKey}</b>
              &nbsp;/&nbsp;{ECHELON_LABELS[unitPlacementPending.echelon]}
            </span>
            <button className="unit-cancel-btn" onClick={() => setUnitPlacementPending(null)}>✕</button>
          </div>
        )}

        {/* Affiliation picker */}
        <div className="unit-section-label">Affiliation</div>
        <div className="unit-aff-row">
          {(["friendly", "hostile", "neutral", "unknown"] as UnitAffiliation[]).map((aff) => (
            <button
              key={aff}
              className={`unit-aff-btn${selectedAffiliation === aff ? " active" : ""}`}
              style={{ "--aff-color": AFFILIATION_COLOR[aff] } as React.CSSProperties}
              onClick={() => setSelectedAffiliation(aff)}
            >
              {AFFILIATION_EMOJI[aff]} {aff.charAt(0).toUpperCase() + aff.slice(1)}
            </button>
          ))}
        </div>

        {/* Unit type picker */}
        <div className="unit-section-label">Unit Type</div>
        <div className="unit-type-grid">
          {FINNISH_UNIT_TYPES.map((ut) => {
            const previewSidc = buildSidc(selectedAffiliation, ut.functionId, selectedEchelon);
            return (
              <button
                key={ut.key}
                className={`unit-type-btn${selectedUnitTypeKey === ut.key ? " active" : ""}`}
                onClick={() => setSelectedUnitTypeKey(ut.key)}
                title={`${ut.finnishName} (${ut.englishName})`}
              >
                <MilSymbol sidc={previewSidc} size={22} />
                <span className="unit-type-abbr">{ut.key}</span>
              </button>
            );
          })}
        </div>

        {/* Echelon picker */}
        <div className="unit-section-label">Echelon</div>
        <div className="unit-echelon-row">
          {(Object.entries(ECHELON_LABELS) as [UnitEchelon, string][]).map(([ech, label]) => (
            <button
              key={ech}
              className={`unit-ech-btn${selectedEchelon === ech ? " active" : ""}`}
              onClick={() => setSelectedEchelon(ech)}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Label input */}
        <div className="unit-section-label">Label (optional)</div>
        <input
          className="unit-label-input"
          type="text"
          placeholder="e.g. Delta Coy"
          value={unitLabel}
          onChange={(e) => setUnitLabel(e.target.value)}
          maxLength={30}
        />

        {/* Place / Cancel button */}
        <button
          className={`analyze-btn${unitPlacementPending ? " unit-cancel-active" : ""}`}
          style={{ marginTop: 8 }}
          onClick={handlePlaceUnit}
        >
          {unitPlacementPending ? "✕ Cancel placement" : "📍 Place on map"}
        </button>

        {/* Placed units list */}
        {units.length > 0 && (
          <>
            <div className="unit-section-label" style={{ marginTop: 10 }}>
              Placed units ({units.length})
              <button
                className="unit-clear-btn"
                onClick={clearUnits}
                title="Remove all units"
              >
                Clear all
              </button>
            </div>
            <div className="unit-list">
              {units.map((u) => {
                const ut = FINNISH_UNIT_TYPES.find((t) => t.key === u.unitTypeKey);
                return (
                  <div key={u.id} className="unit-list-row">
                    <MilSymbol sidc={u.sidc} size={24} />
                    <span className="unit-list-name">
                      {u.label || ut?.finnishName || u.unitTypeKey}
                      <span style={{ color: "var(--text-dim)", fontSize: 10, marginLeft: 4 }}>
                        {ECHELON_LABELS[u.echelon]}
                      </span>
                    </span>
                    <button className="unit-remove-btn" onClick={() => removeUnit(u.id)} title="Remove unit">×</button>
                  </div>
                );
              })}
            </div>
          </>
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
