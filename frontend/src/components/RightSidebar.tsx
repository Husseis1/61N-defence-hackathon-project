import { useStore } from "../store";
import type { CellTowerAnalysis, ChokepointAnalysis, DataSourceStatus, DigiroadAnalysis, McooAnalysis, PopulationAnalysis, SatellitePass, WeatherImpactFlag } from "@ipb/shared";

export function RightSidebar() {
  const sources = useStore((s) => s.sources);
  const weather = useStore((s) => s.weather);

  return (
    <aside className="sidebar right">
      <WeatherPanel />
      <ImpactPanel impacts={weather?.impacts ?? []} />
      <McooPanel />
      <DigiroadPanel />
      <ChokepointPanel />
      <CellTowerPanel />
      <PopulationPanel />
      <SatellitePanel />
      <SourcePanel sources={sources} />
    </aside>
  );
}

function WeatherPanel() {
  const weather = useStore((s) => s.weather);
  if (!weather) {
    return (
      <div className="panel">
        <h2>Weather</h2>
        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>No data.</div>
      </div>
    );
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
      <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 6 }}>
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
        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>No critical thresholds crossed.</div>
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
      <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 6 }}>
        {impacts.length} threshold events in forecast window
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
            <div style={{ color: "var(--text-dim)", fontSize: 10 }}>{i.impact}</div>
          </span>
          <span className={`severity-pill ${i.severity}`}>{i.severity}</span>
        </div>
      ))}
    </div>
  );
}

function McooPanel() {
  const mcoo = useStore((s) => s.mcoo);
  if (!mcoo) {
    return (
      <div className="panel">
        <h2>MCOO Mobility</h2>
        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>Loading terrain analysis…</div>
      </div>
    );
  }
  const { goCount, slowGoCount, noGoCount, totalCells, avgElevation, maxSlope } = mcoo;
  const goPct = ((goCount / totalCells) * 100).toFixed(0);
  const slowPct = ((slowGoCount / totalCells) * 100).toFixed(0);
  const noPct = ((noGoCount / totalCells) * 100).toFixed(0);
  return (
    <div className="panel">
      <h2>MCOO Mobility Classification</h2>
      <div style={{ display: "flex", height: 14, borderRadius: 3, overflow: "hidden", marginBottom: 8 }}>
        <div style={{ width: `${goPct}%`, background: "#4caf50" }} title={`GO: ${goPct}%`} />
        <div style={{ width: `${slowPct}%`, background: "#ffc107" }} title={`SLOW-GO: ${slowPct}%`} />
        <div style={{ width: `${noPct}%`, background: "#f44336" }} title={`NO-GO: ${noPct}%`} />
      </div>
      <div style={{ display: "flex", gap: 12, fontSize: 11, marginBottom: 8 }}>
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
      <div style={{ fontSize: 10, color: "var(--accent)", marginTop: 8 }}>
        ⚠ Slope + land cover → vehicle trafficability (FM 5-33 / ATP 2-01.3)
      </div>
      <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 4 }}>
        Source: {mcoo.source} · {new Date(mcoo.retrievedAt).toLocaleTimeString()}
      </div>
    </div>
  );
}

function SatellitePanel() {
  const satellite = useStore((s) => s.satellite);
  if (!satellite) {
    return (
      <div className="panel">
        <h2>Satellite Overpass Windows</h2>
        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>Loading satellite data…</div>
      </div>
    );
  }
  if (satellite.passes.length === 0) {
    return (
      <div className="panel">
        <h2>Satellite Overpass Windows</h2>
        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>No passes predicted in the next 3 days.</div>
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
      <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 6 }}>
        {satellite.passes.length} passes in next 3 days ·{" "}
        {Array.from(catCounts.entries())
          .map(([cat, n]) => `${cat}: ${n}`)
          .join(" · ")}
      </div>
      <div style={{ fontSize: 10, color: "var(--accent)", marginBottom: 8 }}>
        ⚠ Observation windows — forces may be visible from space during these passes
      </div>
      {upcoming.map((p, idx) => {
        const start = new Date(p.startUTC);
        const hoursUntil = Math.max(0, (start.getTime() - now.getTime()) / 3600000);
        return (
          <div
            key={idx}
            style={{
              fontSize: 11,
              padding: "6px 0",
              borderBottom: "1px dashed var(--border)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <span style={{ fontWeight: 600, color: categoryColor(p.category) }}>{p.satName}</span>
              <span
                style={{
                  fontSize: 9,
                  padding: "1px 5px",
                  borderRadius: 8,
                  background: "rgba(255,255,255,0.06)",
                  color: "var(--text-dim)",
                }}
              >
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
      <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 6 }}>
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
  if (!population) {
    return (
      <div className="panel">
        <h2>Population Density</h2>
        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>Loading population data…</div>
      </div>
    );
  }
  if (population.places.length === 0) {
    return (
      <div className="panel">
        <h2>Population Density</h2>
        <div style={{ fontSize: 12, color: "var(--text-dim)" }}>No populated places found in AO.</div>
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
          <div style={{ fontSize: 10, color: "var(--text-dim)", margin: "8px 0 4px" }}>
            StatFi municipalities
          </div>
          {population.demographics.municipalities
            .sort((a, b) => b.population - a.population)
            .slice(0, 6)
            .map((m, i) => (
              <div
                key={i}
                style={{
                  fontSize: 11,
                  padding: "2px 0",
                  display: "flex",
                  justifyContent: "space-between",
                }}
              >
                <span>{m.name}</span>
                <span style={{ color: "#4ea1ff" }}>{m.population.toLocaleString()}</span>
              </div>
            ))}
        </>
      )}
      <div style={{ fontSize: 10, color: "var(--text-dim)", margin: "8px 0 4px" }}>
        Largest settlements
      </div>
      {top5.map((p, i) => (
        <div
          key={i}
          style={{
            fontSize: 11,
            padding: "2px 0",
            display: "flex",
            justifyContent: "space-between",
          }}
        >
          <span>{p.name}</span>
          <span style={{ color: "var(--accent)" }}>{p.population.toLocaleString()}</span>
        </div>
      ))}
      <div style={{ fontSize: 10, color: "var(--accent)", marginTop: 8 }}>
        ⚠ Population centers affect civilian consideration, urban ops planning, logistics
      </div>
      <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 4 }}>
        Source: {population.source} · {new Date(population.retrievedAt).toLocaleTimeString()}
      </div>
    </div>
  );
}

function DigiroadPanel() {
  const digiroad = useStore((s) => s.digiroad);
  if (!digiroad || digiroad.segments.length === 0) {
    return null; // Don't show panel outside Finland or with no data
  }
  const breakdown = Object.entries(digiroad.roadClassBreakdown)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const restrictedBridges = digiroad.bridges.filter(
    (b) => b.loadCapacity != null && b.loadCapacity < 60,
  );
  return (
    <div className="panel">
      <h2>Digiroad — Finnish Road Network</h2>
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
          <div style={{ fontSize: 10, color: "var(--text-dim)", margin: "8px 0 4px" }}>
            Road class breakdown
          </div>
          {breakdown.map(([cls, count]) => (
            <div
              key={cls}
              style={{
                fontSize: 11,
                padding: "2px 0",
                display: "flex",
                justifyContent: "space-between",
              }}
            >
              <span>{cls}</span>
              <span style={{ color: "var(--accent)" }}>{count}</span>
            </div>
          ))}
        </>
      )}
      <div style={{ fontSize: 10, color: "var(--accent)", marginTop: 8 }}>
        ⚠ Bridge load limits affect heavy vehicle routing (MLC classification)
      </div>
      <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 4 }}>
        Source: {digiroad.source} · {new Date(digiroad.retrievedAt).toLocaleTimeString()}
      </div>
    </div>
  );
}

function ChokepointPanel() {
  const chokepoints = useStore((s) => s.chokepoints);
  if (!chokepoints || chokepoints.nodes.length === 0) {
    return null;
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
      <div style={{ fontSize: 10, color: "var(--text-dim)", margin: "8px 0 4px" }}>
        Top chokepoints by betweenness centrality
      </div>
      {nodes.slice(0, 10).map((n, i) => (
        <div
          key={n.id}
          style={{
            fontSize: 11,
            padding: "3px 0",
            borderBottom: "1px dashed var(--border)",
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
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
      <div style={{ fontSize: 10, color: "var(--accent)", marginTop: 8 }}>
        ⚠ Chokepoints are intersections where road network disruption has greatest impact
      </div>
      <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 4 }}>
        Source: {chokepoints.source} · {new Date(chokepoints.retrievedAt).toLocaleTimeString()}
      </div>
    </div>
  );
}

function CellTowerPanel() {
  const celltowers = useStore((s) => s.celltowers);
  if (!celltowers || celltowers.towers.length === 0) {
    return null;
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
          <div style={{ fontSize: 10, color: "var(--text-dim)", margin: "8px 0 4px" }}>
            Radio type breakdown
          </div>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginBottom: 6 }}>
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
          <div style={{ fontSize: 10, color: "var(--text-dim)", margin: "8px 0 4px" }}>
            Operators
          </div>
          {[...operatorCounts.entries()].sort((a, b) => b[1] - a[1]).map(([op, count]) => (
            <div
              key={op}
              style={{
                fontSize: 11,
                padding: "2px 0",
                display: "flex",
                justifyContent: "space-between",
              }}
            >
              <span>{op}</span>
              <span style={{ color: "var(--accent)" }}>{count}</span>
            </div>
          ))}
        </>
      )}
      <div style={{ fontSize: 10, color: "var(--accent)", marginTop: 8 }}>
        ⚠ Cell tower coverage affects C2 communications planning & EW considerations
      </div>
      <div style={{ fontSize: 10, color: "var(--text-dim)", marginTop: 4 }}>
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

function SourcePanel({ sources }: { sources: DataSourceStatus[] }) {
  return (
    <div className="panel">
      <h2>Data sources (transparency)</h2>
      <div style={{ fontSize: 10, color: "var(--text-dim)", marginBottom: 6 }}>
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
