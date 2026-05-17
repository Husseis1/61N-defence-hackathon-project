import { useState, type ReactNode } from "react";
import { useStore } from "../store";
import type { CellTowerAnalysis, ChokepointAnalysis, DataSourceStatus, DigiroadAnalysis, FlightState, McooAnalysis, PopulationAnalysis, SatellitePass, WeatherAnalysis, WeatherImpactFlag } from "@ipb/shared";

function PanelError({ error }: { error?: string }) {
  if (!error) return null;
  return <div className="panel-error">⚠ {error}</div>;
}

function PanelLoading({ label, loading, error }: { label: string; loading?: boolean; error?: string }) {
  return (
    <div className="panel">
      <h2>{label}</h2>
      {error
        ? <PanelError error={error} />
        : <div className="text-dim">{loading !== false ? "Loading…" : "No data."}</div>
      }
    </div>
  );
}

function AccordionWrap({ title, defaultOpen = false, children }: {
  title: string;
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className={`accordion-wrap${open ? " accordion-open" : ""}`}>
      <button className="accordion-toggle" onClick={() => setOpen(!open)} type="button">
        <span>{title}</span>
        <span className={`accordion-chevron${open ? " open" : ""}`}>▾</span>
      </button>
      {open && children}
    </div>
  );
}

export function RightSidebar() {
  const sources = useStore((s) => s.sources);
  const weather = useStore((s) => s.weather);

  return (
    <aside className="sidebar right">
      <AccordionWrap title="Weather — current" defaultOpen>
        <WeatherPanel />
      </AccordionWrap>
      <AccordionWrap title="Operational impact (next 120h)">
        <ImpactPanel impacts={weather?.impacts ?? []} />
      </AccordionWrap>
      <AccordionWrap title="Weather Effects Matrix">
        <WeatherEffectsPanel />
      </AccordionWrap>
      <AccordionWrap title="MCOO Mobility" defaultOpen>
        <McooPanel />
      </AccordionWrap>
      <AccordionWrap title="Terrain Effects Matrix">
        <TerrainEffectsPanel />
      </AccordionWrap>
      <AccordionWrap title="Viewshed / Line of Sight">
        <ViewshedPanel />
      </AccordionWrap>
      <AccordionWrap title="Road Network Analysis">
        <DigiroadPanel />
      </AccordionWrap>
      <AccordionWrap title="Chokepoint Detection">
        <ChokepointPanel />
      </AccordionWrap>
      <AccordionWrap title="📡 Cell Towers">
        <CellTowerPanel />
      </AccordionWrap>
      <AccordionWrap title="✈️ Flight Tracker">
        <FlightsPanel />
      </AccordionWrap>
      <AccordionWrap title="Population Density">
        <PopulationPanel />
      </AccordionWrap>
      <AccordionWrap title="Satellite Overpass Windows">
        <SatellitePanel />
      </AccordionWrap>
      <AccordionWrap title="Data sources">
        <SourcePanel sources={sources} />
      </AccordionWrap>
    </aside>
  );
}

function WeatherPanel() {
  const weather = useStore((s) => s.weather);
  const error = useStore((s) => s.errors["weather"]);
  const loading = useStore((s) => s.layerLoading["weather"]);
  if (!weather) {
    return <PanelLoading label="Weather" loading={loading} error={error} />;
  }
  const now = weather.forecast[0];
  return (
    <div className="panel">
      <h2>Weather — current</h2>
      <div className="stat">
        <span className="label">Temperature</span>
        <span className="value">{now.temperatureC.toFixed(1)}°C</span>
      </div>
      <div className="stat">
        <span className="label">Wind</span>
        <span className="value">
          {now.windSpeedMs.toFixed(1)} m/s{now.windGustMs ? ` (gust ${now.windGustMs.toFixed(1)})` : ""}
        </span>
      </div>
      <div className="stat">
        <span className="label">Precipitation</span>
        <span className="value">{now.precipitationMm.toFixed(1)} mm</span>
      </div>
      {now.visibilityKm != null && (
        <div className="stat">
          <span className="label">Visibility</span>
          <span className="value">{now.visibilityKm.toFixed(1)} km</span>
        </div>
      )}
      <div className="stat">
        <span className="label">Cloud cover</span>
        <span className="value">{now.cloudCoverPct ?? "—"}%</span>
      </div>
      <div className="panel-source">
        Source: {weather.source} · {new Date(weather.retrievedAt).toLocaleTimeString()}
      </div>
    </div>
  );
}

function ImpactPanel({ impacts }: { impacts: WeatherImpactFlag[] }) {
  if (impacts.length === 0) {
    return (
      <div className="panel">
        <h2>Operational impact (next 120h)</h2>
        <div className="text-dim-sm" style={{ marginBottom: 6 }}>
          Forecasted weather events crossing military doctrine thresholds for drones, aviation, ground mobility, and personnel safety.
        </div>
        <div className="text-dim">No critical thresholds crossed in the next 5 days — conditions favorable for all operations.</div>
      </div>
    );
  }
  // Show the next few critical/high impacts.
  const priority = { critical: 0, high: 1, medium: 2, low: 3, none: 4 } as const;
  const sorted = [...impacts].sort(
    (a, b) => priority[a.severity] - priority[b.severity] || a.time.localeCompare(b.time),
  );
  return (
    <div className="panel">
      <h2>Operational impact (next 120h)</h2>
      <div className="text-dim-sm" style={{ marginBottom: 6 }}>
        {impacts.length} threshold events — plan movement windows, drone ops, and force protection around these.
      </div>
      {sorted.slice(0, 8).map((i, idx) => (
        <div key={idx} className="impact-row">
          <span style={{ color: "var(--text-dim)" }}>
            {new Date(i.time).toLocaleString([], {
              month: "short",
              day: "numeric",
              hour: "2-digit",
            })}
          </span>
          <span>
            <strong style={{ textTransform: "capitalize" }}>{i.factor}</strong> {i.value.toFixed(1)} {i.unit}
            <div className="text-dim-sm">{i.impact}</div>
          </span>
          <span className={`severity-pill ${i.severity}`}>{i.severity}</span>
        </div>
      ))}
    </div>
  );
}

function McooPanel() {
  const mcoo = useStore((s) => s.mcoo);
  const error = useStore((s) => s.errors["mcoo"]);
  const loading = useStore((s) => s.layerLoading["mcoo"]);
  if (!mcoo) {
    return <PanelLoading label="MCOO Mobility" loading={loading} error={error} />;
  }
  const { goCount, slowGoCount, noGoCount, totalCells, avgElevation, maxSlope } = mcoo;
  const goPct = ((goCount / totalCells) * 100).toFixed(0);
  const slowPct = ((slowGoCount / totalCells) * 100).toFixed(0);
  const noPct = ((noGoCount / totalCells) * 100).toFixed(0);
  return (
    <div className="panel">
      <h2>MCOO Mobility Classification</h2>
      <div className="mcoo-bar">
        <div style={{ width: `${goPct}%`, background: "#4caf50" }} title={`GO: ${goPct}%`} />
        <div style={{ width: `${slowPct}%`, background: "#ffc107" }} title={`SLOW-GO: ${slowPct}%`} />
        <div style={{ width: `${noPct}%`, background: "#f44336" }} title={`NO-GO: ${noPct}%`} />
      </div>
      <div className="mcoo-legend">
        <span style={{ color: "#4caf50" }}>● GO {goPct}%</span>
        <span style={{ color: "#ffc107" }}>● SLOW {slowPct}%</span>
        <span style={{ color: "#f44336" }}>● NO-GO {noPct}%</span>
      </div>
      <div className="stat">
        <span className="label">Avg elevation</span>
        <span className="value">{avgElevation} m</span>
      </div>
      <div className="stat">
        <span className="label">Max slope</span>
        <span className="value">{maxSlope}°</span>
      </div>
      <div className="stat">
        <span className="label">Grid cells</span>
        <span className="value">{totalCells.toLocaleString()}</span>
      </div>
      <div className="panel-warn">
        ⚠ Slope + land cover → vehicle trafficability (FM 5-33 / ATP 2-01.3)
      </div>
      <div className="panel-source">
        Source: {mcoo.source} · {new Date(mcoo.retrievedAt).toLocaleTimeString()}
      </div>
    </div>
  );
}

function SatellitePanel() {
  const satellite = useStore((s) => s.satellite);
  const error = useStore((s) => s.errors["satellite"]);
  const loading = useStore((s) => s.layerLoading["satellite"]);
  if (!satellite) {
    return <PanelLoading label="Satellite Overpass Windows" loading={loading} error={error} />;
  }
  if (satellite.passes.length === 0) {
    return (
      <div className="panel">
        <h2>Satellite Overpass Windows</h2>
        <div className="text-dim">No passes predicted in the next 3 days.</div>
      </div>
    );
  }
  // Group passes by category for operational relevance.
  const catCounts = new Map<string, number>();
  for (const p of satellite.passes) {
    catCounts.set(p.category, (catCounts.get(p.category) ?? 0) + 1);
  }
  // Show next upcoming passes sorted chronologically (already sorted from backend).
  const upcoming = satellite.passes.filter((p) => new Date(p.startUTC) > new Date()).slice(0, 10);
  const now = new Date();
  return (
    <div className="panel">
      <h2>Satellite Overpass Windows</h2>
      <div className="text-dim-sm" style={{ marginBottom: 6 }}>
        {satellite.passes.length} passes in next 3 days ·{" "}
        {Array.from(catCounts.entries())
          .map(([cat, n]) => `${cat}: ${n}`)
          .join(" · ")}
      </div>
      <div className="panel-warn" style={{ marginTop: 0, marginBottom: 8 }}>
        ⚠ Observation windows — forces may be visible from space during these passes
      </div>
      {upcoming.map((p, idx) => {
        const start = new Date(p.startUTC);
        const hoursUntil = Math.max(0, (start.getTime() - now.getTime()) / 3600000);
        return (
          <div
            key={idx}
            className="sat-pass-row"
          >
            <div className="sat-pass-header">
              <span style={{ fontWeight: 600, color: categoryColor(p.category) }}>{p.satName}</span>
              <span className="sat-category-tag">
                {p.category}
              </span>
            </div>
            <div style={{ color: "var(--text-dim)", fontSize: 10, marginTop: 2 }}>
              {start.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric" })}{" "}
              {start.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              {" → "}
              {new Date(p.endUTC).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}
              {" · "}
              {p.duration}s · max el {p.maxElevation.toFixed(0)}° {p.maxAzCompass}
            </div>
            <div style={{ color: "var(--text-dim)", fontSize: 10 }}>
              {hoursUntil < 1
                ? `⚡ in ${Math.round(hoursUntil * 60)} min`
                : hoursUntil < 24
                  ? `in ${hoursUntil.toFixed(1)}h`
                  : `in ${(hoursUntil / 24).toFixed(1)} days`}
            </div>
          </div>
        );
      })}
      <div className="panel-source" style={{ marginTop: 6 }}>
        Source: N2YO · {new Date(satellite.retrievedAt).toLocaleTimeString()}
      </div>
    </div>
  );
}

function categoryColor(cat: string): string {
  switch (cat) {
    case "Military":
      return "#ff6b6b";
    case "Earth Resources":
      return "#4caf50";
    case "Weather":
      return "#4ea1ff";
    case "Space Station":
      return "#ffb84a";
    default:
      return "var(--text)";
  }
}

function PopulationPanel() {
  const population = useStore((s) => s.population);
  const error = useStore((s) => s.errors["population"]);
  const loading = useStore((s) => s.layerLoading["population"]);
  if (!population) {
    return <PanelLoading label="Population Density" loading={loading} error={error} />;
  }
  if (population.places.length === 0) {
    return (
      <div className="panel">
        <h2>Population Density</h2>
        <div className="text-dim">No populated places found in AO.</div>
      </div>
    );
  }
  const top5 = [...population.places]
    .sort((a, b) => b.population - a.population)
    .slice(0, 5);
  return (
    <div className="panel">
      <h2>Population Density</h2>
      <div className="stat">
        <span className="label">Total population</span>
        <span className="value">{population.totalPopulation.toLocaleString()}</span>
      </div>
      <div className="stat">
        <span className="label">Area</span>
        <span className="value">{population.areaKm2.toLocaleString()} km²</span>
      </div>
      <div className="stat">
        <span className="label">Avg density</span>
        <span className="value">{population.avgDensityPerKm2} /km²</span>
      </div>
      {population.worldpopTotal != null && (
        <div className="stat">
          <span className="label">WorldPop estimate</span>
          <span className="value">{Math.round(population.worldpopTotal).toLocaleString()}</span>
        </div>
      )}
      {population.demographics && population.demographics.municipalities.length > 0 && (
        <>
          <div className="panel-section-label">
            StatFi municipalities
          </div>
          {population.demographics.municipalities
            .sort((a, b) => b.population - a.population)
            .slice(0, 6)
            .map((m, i) => (
              <div key={i} className="list-row">
                <span>{m.name}</span>
                <span style={{ color: "#4ea1ff" }}>{m.population.toLocaleString()}</span>
              </div>
            ))}
        </>
      )}
      <div className="panel-section-label">
        Largest settlements
      </div>
      {top5.map((p, i) => (
        <div key={i} className="list-row">
          <span>{p.name}</span>
          <span style={{ color: "var(--accent)" }}>{p.population.toLocaleString()}</span>
        </div>
      ))}
      <div className="panel-warn">
        ⚠ Population centers affect civilian consideration, urban ops planning, logistics
      </div>
      <div className="panel-source">
        Source: {population.source} · {new Date(population.retrievedAt).toLocaleTimeString()}
      </div>
    </div>
  );
}

function DigiroadPanel() {
  const digiroad = useStore((s) => s.digiroad);
  const error = useStore((s) => s.errors["digiroad"]);
  const loading = useStore((s) => s.layerLoading["digiroad"]);
  if (!digiroad || digiroad.segments.length === 0) {
    return <PanelLoading label="Road Network" loading={loading} error={error} />;
  }
  const src = digiroad.source ?? "";
  const panelTitle = src.includes("mml") ? "Road Network — MML/Digiroad" : "Road Network — OpenStreetMap";
  const breakdown = Object.entries(digiroad.roadClassBreakdown)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const restrictedBridges = digiroad.bridges.filter(
    (b) => b.loadCapacity != null && b.loadCapacity < 60,
  );
  return (
    <div className="panel">
      <h2>{panelTitle}</h2>
      <div className="stat">
        <span className="label">Total road network</span>
        <span className="value">{digiroad.totalRoadKm} km</span>
      </div>
      <div className="stat">
        <span className="label">Road segments</span>
        <span className="value">{digiroad.segments.length.toLocaleString()}</span>
      </div>
      <div className="stat">
        <span className="label">Bridges</span>
        <span className="value">{digiroad.bridges.length}</span>
      </div>
      {restrictedBridges.length > 0 && (
        <div className="stat">
          <span className="label" style={{ color: "var(--accent)" }}>
            ⚠ Restricted bridges (&lt;60t)
          </span>
          <span className="value" style={{ color: "#ff6b6b" }}>
            {restrictedBridges.length}
          </span>
        </div>
      )}
      {breakdown.length > 0 && (
        <>
          <div className="panel-section-label">
            Road class breakdown
          </div>
          {breakdown.map(([cls, count]) => (
            <div key={cls} className="list-row">
              <span>{cls}</span>
              <span style={{ color: "var(--accent)" }}>{count}</span>
            </div>
          ))}
        </>
      )}
      <div className="panel-warn">
        ⚠ Bridge load limits affect heavy vehicle routing (MLC classification)
      </div>
      <div className="panel-source">
        Source: {digiroad.source} · {new Date(digiroad.retrievedAt).toLocaleTimeString()}
      </div>
    </div>
  );
}

function ChokepointPanel() {
  const chokepoints = useStore((s) => s.chokepoints);
  const error = useStore((s) => s.errors["chokepoints"]);
  const loading = useStore((s) => s.layerLoading["chokepoints"]);
  if (!chokepoints || chokepoints.nodes.length === 0) {
    return <PanelLoading label="Chokepoint Detection" loading={loading} error={error} />;
  }
  const { nodes, graphStats } = chokepoints;
  return (
    <div className="panel">
      <h2>Chokepoint Detection</h2>
      <div className="stat">
        <span className="label">Critical chokepoints</span>
        <span className="value">{nodes.length}</span>
      </div>
      <div className="stat">
        <span className="label">Graph nodes / edges</span>
        <span className="value">{graphStats.totalNodes.toLocaleString()} / {graphStats.totalEdges.toLocaleString()}</span>
      </div>
      <div className="stat">
        <span className="label">Components</span>
        <span className="value">{graphStats.components}</span>
      </div>
      <div className="panel-section-label">
        Top chokepoints by betweenness centrality
      </div>
      {nodes.slice(0, 10).map((n, i) => (
        <div key={n.id} className="chokepoint-row">
          <span>
            <span style={{ color: "var(--text-dim)", marginRight: 4 }}>#{i + 1}</span>
            {n.roadNames.length > 0 ? n.roadNames.slice(0, 2).join(" / ") : `${n.lat.toFixed(4)}, ${n.lon.toFixed(4)}`}
          </span>
          <span style={{
            color: n.normalizedScore > 0.7 ? "#ff6b6b" : n.normalizedScore > 0.4 ? "#ffc107" : "#4ea1ff",
            fontWeight: 600,
            fontSize: 10,
          }}>
            {(n.normalizedScore * 100).toFixed(0)}%
          </span>
        </div>
      ))}
      <div className="panel-warn">
        ⚠ Chokepoints are intersections where road network disruption has greatest impact
      </div>
      <div className="panel-source">
        Source: {chokepoints.source} · {new Date(chokepoints.retrievedAt).toLocaleTimeString()}
      </div>
    </div>
  );
}

function FlightsPanel() {
  const flights = useStore((s) => s.flights);
  const creditsRemaining = useStore((s) => s.flightCreditsRemaining);
  const flightsEnabled = useStore((s) => s.layers.flights);

  if (!flightsEnabled) {
    return (
      <div className="panel">
        <h2>✈️ Flight Tracker</h2>
        <div className="text-dim">Enable "Flight tracker" layer to see live aircraft.</div>
        <div style={{ fontSize: 10, color: "var(--warning)", marginTop: 6, padding: "4px 6px", background: "rgba(255,170,0,0.1)", borderRadius: 4 }}>
          ⚠ OpenSky Network: 400 free credits/day. Each poll = 1 credit. Polling every 60s when enabled.
        </div>
      </div>
    );
  }

  const countryCounts = new Map<string, number>();
  let airborne = 0;
  for (const f of flights) {
    countryCounts.set(f.originCountry, (countryCounts.get(f.originCountry) ?? 0) + 1);
    if (!f.onGround) airborne++;
  }
  const topCountries = [...countryCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);

  return (
    <div className="panel">
      <h2>✈️ Flight Tracker</h2>
      {creditsRemaining <= 20 && (
        <div style={{ fontSize: 10, color: "#ff4444", padding: "4px 6px", background: "rgba(255,0,0,0.1)", borderRadius: 4, marginBottom: 6 }}>
          ⚠ Only {creditsRemaining} credits remaining. Tracking may stop soon.
        </div>
      )}
      <div className="stat">
        <span className="label">Aircraft visible</span>
        <span className="value">{flights.length}</span>
      </div>
      <div className="stat">
        <span className="label">Airborne</span>
        <span className="value">{airborne}</span>
      </div>
      <div className="stat">
        <span className="label">Credits remaining</span>
        <span className="value">{creditsRemaining}/400</span>
      </div>
      {topCountries.length > 0 && (
        <div style={{ marginTop: 6 }}>
          <div style={{ fontSize: 10, color: "var(--text-dim)", textTransform: "uppercase", marginBottom: 2 }}>Top origin countries</div>
          {topCountries.map(([country, count]) => (
            <div key={country} className="stat">
              <span className="label">{country}</span>
              <span className="value">{count}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function CellTowerPanel() {
  const celltowers = useStore((s) => s.celltowers);
  const error = useStore((s) => s.errors["celltowers"]);
  const loading = useStore((s) => s.layerLoading["celltowers"]);
  if (!celltowers || celltowers.towers.length === 0) {
    return <PanelLoading label="📡 Cell Towers" loading={loading} error={error} />;
  }
  const { towers, totalCount, radioBreakdown, avgRangeM } = celltowers;
  const radioEntries = Object.entries(radioBreakdown).sort((a, b) => b[1] - a[1]);

  // Find operators
  const operatorCounts = new Map<string, number>();
  for (const t of towers) {
    if (t.operator) operatorCounts.set(t.operator, (operatorCounts.get(t.operator) ?? 0) + 1);
  }

  return (
    <div className="panel">
      <h2>📡 Cell Towers</h2>
      <div className="stat">
        <span className="label">Total towers</span>
        <span className="value">{totalCount}</span>
      </div>
      <div className="stat">
        <span className="label">Avg coverage radius</span>
        <span className="value">{(avgRangeM / 1000).toFixed(1)} km</span>
      </div>
      {radioEntries.length > 0 && (
        <>
          <div className="panel-section-label">
            Radio type breakdown
          </div>
          <div className="radio-tag-wrap">
            {radioEntries.map(([radio, count]) => (
              <span
                key={radio}
                style={{
                  fontSize: 11,
                  padding: "2px 8px",
                  borderRadius: 10,
                  background: radioTagColor(radio),
                  color: "#fff",
                  fontWeight: 600,
                }}
              >
                {radio}: {count}
              </span>
            ))}
          </div>
        </>
      )}
      {operatorCounts.size > 0 && (
        <>
          <div className="panel-section-label">
            Operators
          </div>
          {[...operatorCounts.entries()].sort((a, b) => b[1] - a[1]).map(([op, count]) => (
            <div key={op} className="list-row">
              <span>{op}</span>
              <span style={{ color: "var(--accent)" }}>{count}</span>
            </div>
          ))}
        </>
      )}
      <div className="panel-warn">
        ⚠ Cell tower coverage affects C2 communications planning & EW considerations
      </div>
      <div className="panel-source">
        Source: {celltowers.source} · {new Date(celltowers.retrievedAt).toLocaleTimeString()}
      </div>
    </div>
  );
}

function radioTagColor(radio: string): string {
  switch (radio) {
    case "LTE": return "#4ea1ff";
    case "NR": return "#7c4dff";
    case "UMTS": return "#ff9800";
    case "GSM": return "#4caf50";
    default: return "#607d8b";
  }
}

// ── Terrain Effects Matrix (IPB doctrine product) ────────────────

type Mobility = "GO" | "SLOW" | "NO-GO";
const TERRAIN_COLS = ["Open", "Forest", "Urban", "Wetland", "Water", "Steep >25°"] as const;
const FORCE_ROWS: { label: string; values: Record<typeof TERRAIN_COLS[number], Mobility> }[] = [
  { label: "Wheeled vehicles", values: { "Open": "GO", "Forest": "SLOW", "Urban": "SLOW", "Wetland": "NO-GO", "Water": "NO-GO", "Steep >25°": "NO-GO" } },
  { label: "Tracked vehicles", values: { "Open": "GO", "Forest": "SLOW", "Urban": "SLOW", "Wetland": "SLOW", "Water": "NO-GO", "Steep >25°": "SLOW" } },
  { label: "Dismounted infantry", values: { "Open": "GO", "Forest": "GO", "Urban": "GO", "Wetland": "SLOW", "Water": "NO-GO", "Steep >25°": "SLOW" } },
];

function mobilityColor(m: Mobility): string {
  if (m === "GO") return "#4caf50";
  if (m === "SLOW") return "#ffc107";
  return "#f44336";
}

function TerrainEffectsPanel() {
  const mcoo = useStore((s) => s.mcoo);
  if (!mcoo) return null;
  return (
    <div className="panel">
      <h2>Terrain Effects Matrix</h2>
      <div className="text-dim-sm" style={{ marginBottom: 6 }}>
        Mobility impact by force type × terrain (FM 5-33 / ATP 2-01.3)
      </div>
      <div className="effects-matrix-wrap">
        <table className="effects-matrix">
          <thead>
            <tr>
              <th>Force type</th>
              {TERRAIN_COLS.map((c) => <th key={c}>{c}</th>)}
            </tr>
          </thead>
          <tbody>
            {FORCE_ROWS.map((row) => (
              <tr key={row.label}>
                <td className="effects-matrix-label">{row.label}</td>
                {TERRAIN_COLS.map((col) => {
                  const m = row.values[col];
                  return (
                    <td key={col} style={{ color: mobilityColor(m), fontWeight: 600, textAlign: "center" }}>
                      {m}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="panel-warn">
        ⚠ Based on standard doctrine thresholds — actual conditions depend on weather, season, soil type
      </div>
    </div>
  );
}

// ── Weather Effects Matrix (IPB doctrine product) ────────────────

type WxStatus = "ok" | "degraded" | "denied";
function wxIcon(s: WxStatus): string {
  if (s === "ok") return "✅";
  if (s === "degraded") return "⚠️";
  return "❌";
}
function wxColor(s: WxStatus): string {
  if (s === "ok") return "#4caf50";
  if (s === "degraded") return "#ffc107";
  return "#f44336";
}

function evaluateWxCapability(
  label: string,
  wind: number,
  vis: number | undefined,
  precip: number,
  cloud: number | undefined,
  temp: number,
): Record<string, WxStatus> {
  const res: Record<string, WxStatus> = { Wind: "ok", Visibility: "ok", Precip: "ok", Cloud: "ok", Temp: "ok" };

  switch (label) {
    case "Small UAS":
      res.Wind = wind >= 8 ? "denied" : wind >= 5 ? "degraded" : "ok";
      res.Precip = precip >= 5 ? "degraded" : "ok";
      res.Temp = temp <= -20 ? "denied" : temp <= 0 ? "degraded" : "ok";
      break;
    case "Medium UAS":
      res.Wind = wind >= 15 ? "denied" : wind >= 8 ? "degraded" : "ok";
      res.Precip = precip >= 5 ? "degraded" : "ok";
      res.Temp = temp <= -20 ? "denied" : temp <= 0 ? "degraded" : "ok";
      break;
    case "Rotary-wing":
      res.Wind = wind >= 15 ? "denied" : "ok";
      if (vis != null) res.Visibility = vis < 1 ? "denied" : vis < 5 ? "degraded" : "ok";
      res.Precip = precip >= 5 ? "degraded" : "ok";
      break;
    case "Ground mobility":
      res.Precip = precip >= 5 ? "degraded" : "ok";
      res.Temp = temp <= 0 ? "degraded" : "ok"; // frozen ground = improved
      break;
    case "Visual observation":
      if (vis != null) res.Visibility = vis < 1 ? "denied" : vis < 5 ? "degraded" : "ok";
      if (cloud != null) res.Cloud = cloud >= 80 ? "degraded" : "ok";
      break;
    case "Satellite imagery":
      if (cloud != null) res.Cloud = cloud >= 80 ? "denied" : "ok";
      break;
  }
  return res;
}

const WX_CAPABILITIES = ["Small UAS", "Medium UAS", "Rotary-wing", "Ground mobility", "Visual observation", "Satellite imagery"];
const WX_FACTORS = ["Wind", "Visibility", "Precip", "Cloud", "Temp"];

function WeatherEffectsPanel() {
  const weather = useStore((s) => s.weather);
  if (!weather?.forecast.length) return null;
  const now = weather.forecast[0];
  const rows = WX_CAPABILITIES.map((cap) => ({
    label: cap,
    cells: evaluateWxCapability(cap, now.windSpeedMs, now.visibilityKm, now.precipitationMm, now.cloudCoverPct, now.temperatureC),
  }));
  return (
    <div className="panel">
      <h2>Weather Effects Matrix</h2>
      <div className="text-dim-sm" style={{ marginBottom: 6 }}>
        Current conditions impact on capabilities
      </div>
      <div className="effects-matrix-wrap">
        <table className="effects-matrix">
          <thead>
            <tr>
              <th>Capability</th>
              {WX_FACTORS.map((f) => <th key={f}>{f}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.label}>
                <td className="effects-matrix-label">{row.label}</td>
                {WX_FACTORS.map((f) => {
                  const s = row.cells[f];
                  return (
                    <td key={f} style={{ color: wxColor(s), textAlign: "center" }}>
                      {wxIcon(s)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="panel-source">
        Based on: wind {now.windSpeedMs.toFixed(1)} m/s · vis {now.visibilityKm?.toFixed(1) ?? "—"} km · precip {now.precipitationMm.toFixed(1)} mm · cloud {now.cloudCoverPct ?? "—"}% · temp {now.temperatureC.toFixed(1)}°C
      </div>
    </div>
  );
}

function ViewshedPanel() {
  const viewshed = useStore((s) => s.viewshed);
  const loading = useStore((s) => s.viewshedLoading);
  if (!viewshed && !loading) {
    return (
      <div className="panel">
        <h2>Viewshed / Line of Sight</h2>
        <div className="text-dim-sm" style={{ marginBottom: 6 }}>
          OAKOC — Observation & Fields of Fire: determines what terrain an observer can see and where dead ground exists. Critical for positioning OPs, weapon systems, and identifying covered approaches.
        </div>
        <div className="text-dim">Right-click on the map to analyze line of sight from any point.</div>
      </div>
    );
  }
  if (loading) {
    return <PanelLoading label="Viewshed / Line of Sight" loading={true} />;
  }
  if (!viewshed) return null;
  return (
    <div className="panel">
      <h2>Viewshed / Line of Sight</h2>
      <div className="stat">
        <span className="label">Observer elevation</span>
        <span className="value">{viewshed.observer.elevation} m + {viewshed.observer.height} m</span>
      </div>
      <div className="stat">
        <span className="label">Visible area</span>
        <span className="value" style={{ color: viewshed.visiblePct > 50 ? "#4caf50" : "#ffc107" }}>{viewshed.visiblePct}%</span>
      </div>
      <div className="stat">
        <span className="label">Max range</span>
        <span className="value">{(viewshed.maxRange / 1000).toFixed(1)} km</span>
      </div>
      <div className="stat">
        <span className="label">Grid cells</span>
        <span className="value">{viewshed.totalCount.toLocaleString()} ({viewshed.gridResolution}m res)</span>
      </div>
      <div className="panel-warn">
        ⚠ OAKOC: Observation & Fields of Fire — green = visible, red = dead ground
      </div>
      <div className="text-dim-sm" style={{ marginTop: 4 }}>
        Visible area &gt;50% favors the observer; &lt;30% indicates significant dead ground — enemy may exploit covered approaches.
      </div>
      <div className="panel-source">
        Source: {viewshed.source} · {new Date(viewshed.retrievedAt).toLocaleTimeString()}
      </div>
    </div>
  );
}

function SourcePanel({ sources }: { sources: DataSourceStatus[] }) {
  return (
    <div className="panel">
      <h2>Data sources (transparency)</h2>
      <div className="text-dim-sm" style={{ marginBottom: 6 }}>
        Live availability per source. ✅ = used · ⚠️ = partial/fallback · ❌ = unavailable.
      </div>
      {sources.map((s) => (
        <div key={s.id} className="source-row">
          <div>
            <div className="source-name">{s.name}</div>
            <div className="source-meta">
              {s.category}
              {s.message ? ` · ${s.message}` : ""}
              {s.fallbackUsed ? ` · fallback: ${s.fallbackUsed}` : ""}
            </div>
          </div>
          <span className={`source-badge ${s.status}`}>{s.status}</span>
        </div>
      ))}
    </div>
  );
}
