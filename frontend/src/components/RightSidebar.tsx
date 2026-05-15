import { useStore } from "../store";
import type { DataSourceStatus, WeatherImpactFlag } from "@ipb/shared";
import { MissionChat } from "./MissionChat";

export function RightSidebar() {
  const sources = useStore((s) => s.sources);
  const weather = useStore((s) => s.weather);

  return (
    <aside className="sidebar right">
      <MissionChat />
      <WeatherPanel />
      <ImpactPanel impacts={weather?.impacts ?? []} />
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
