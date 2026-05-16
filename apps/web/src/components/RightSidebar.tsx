import type { AOI, GeoFeature, MissionPlan, OverpassWindow, SatellitePosition } from "../types";

export function RightSidebar({
  aoi,
  layers,
  satellites,
  overpasses,
  plan,
}: {
  aoi?: AOI;
  layers: Record<string, GeoFeature[]>;
  satellites: SatellitePosition[];
  overpasses: OverpassWindow[];
  plan?: MissionPlan;
}) {
  const weather = layers.weather?.[0];
  const terrain = layers.terrain?.[0];
  const infrastructure = layers.infrastructure ?? [];
  const telecom = layers.telecom?.[0];
  const demographics = layers.demographics?.[0];

  return (
    <aside className="sidebar right-sidebar">
      <section className="panel">
        <h2>Area Overview</h2>
        <p className="summary-copy">{aoi?.description ?? "Loading area context..."}</p>
        <div className="stat">
          <span>Visible datasets</span>
          <strong>{Object.values(layers).filter((items) => items.length > 0).length}</strong>
        </div>
        <div className="stat">
          <span>Satellites tracked</span>
          <strong>{satellites.length}</strong>
        </div>
      </section>

      <section className="panel">
        <h2>Weather</h2>
        <div className="stat">
          <span>Temperature</span>
          <strong>{formatValue(weather?.properties.temperature_c, " C")}</strong>
        </div>
        <div className="stat">
          <span>Wind</span>
          <strong>{formatValue(weather?.properties.wind_mps, " m/s")}</strong>
        </div>
        <div className="stat">
          <span>Visibility</span>
          <strong>{formatValue(weather?.properties.visibility_km, " km")}</strong>
        </div>
        <p className="summary-copy">{String(weather?.properties.forecast ?? "No weather data.")}</p>
      </section>

      <section className="panel">
        <h2>Operational Picture</h2>
        <div className="stat">
          <span>Terrain mobility</span>
          <strong>{String(terrain?.properties.mobility ?? "Unknown")}</strong>
        </div>
        <div className="stat">
          <span>Terrain cover</span>
          <strong>{String(terrain?.properties.cover ?? "Unknown")}</strong>
        </div>
        <div className="stat">
          <span>Infrastructure items</span>
          <strong>{infrastructure.length}</strong>
        </div>
        <div className="stat">
          <span>Telecom coverage</span>
          <strong>{String(telecom?.properties.coverage ?? "Unknown")}</strong>
        </div>
        <div className="stat">
          <span>Population density</span>
          <strong>{formatValue(demographics?.properties.population_density_km2, " /km2")}</strong>
        </div>
      </section>

      <section className="panel">
        <h2>Surveillance</h2>
        <div className="stat">
          <span>Next overpass</span>
          <strong>{overpasses[0] ? formatTime(overpasses[0].start) : "None"}</strong>
        </div>
        <div className="stat">
          <span>Overpass windows</span>
          <strong>{overpasses.length}</strong>
        </div>
      </section>

      {plan && (
        <section className="panel">
          <h2>Plan Assessment</h2>
          {Object.entries(plan.assessment).map(([label, value]) => (
            <div className="assessment-row" key={label}>
              <span>{label.replaceAll("_", " ")}</span>
              <p>{value}</p>
            </div>
          ))}
        </section>
      )}
    </aside>
  );
}

function formatValue(value: unknown, suffix: string) {
  return typeof value === "number" ? `${value}${suffix}` : "Unknown";
}

function formatTime(value: string) {
  return new Date(value).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
}
