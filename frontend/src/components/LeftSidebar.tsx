import { useStore } from "../store";
import type { LayerId } from "../store";

const LAYERS: { id: LayerId; label: string; group: string }[] = [
  { id: "roads", label: "Roads", group: "Infrastructure" },
  { id: "bridges", label: "Bridges (chokepoints)", group: "Infrastructure" },
  { id: "infrastructure", label: "Key facilities", group: "Infrastructure" },
  { id: "landuse", label: "Land use / cover", group: "Terrain" },
  { id: "ais", label: "Maritime (AIS live)", group: "Maritime" },
  { id: "satellites", label: "Satellite overpasses", group: "Space" },
  { id: "population", label: "Population density", group: "Demographics" },
  { id: "terrain3d", label: "3D terrain (post-MVP)", group: "Terrain" },
];

export function LeftSidebar() {
  const layers = useStore((s) => s.layers);
  const toggleLayer = useStore((s) => s.toggleLayer);
  const osm = useStore((s) => s.osm);
  const vessels = useStore((s) => s.vessels);
  const satellite = useStore((s) => s.satellite);
  const population = useStore((s) => s.population);

  const groups = Array.from(new Set(LAYERS.map((l) => l.group)));

  return (
    <aside className="sidebar left">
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
              <label key={l.id} className="layer-toggle">
                <input
                  type="checkbox"
                  checked={layers[l.id]}
                  onChange={() => toggleLayer(l.id)}
                  disabled={l.id === "terrain3d"}
                />
                <span>{l.label}</span>
              </label>
            ))}
          </div>
        ))}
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
