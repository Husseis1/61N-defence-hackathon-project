import { CloudSun, Globe2, RadioTower, Route, Satellite, Trees } from "lucide-react";
import type { OverpassWindow } from "../types";

const layers = [
  { id: "terrain", label: "Terrain", icon: Trees },
  { id: "weather", label: "Weather", icon: CloudSun },
  { id: "infrastructure", label: "Infrastructure", icon: Route },
  { id: "telecom", label: "Telecom", icon: RadioTower },
  { id: "demographics", label: "Demographics", icon: Globe2 },
  { id: "satellites", label: "Satellites", icon: Satellite },
] as const;

export function LayerPanel({
  enabledLayers,
  nextOverpass,
  onToggle,
}: {
  enabledLayers: Record<string, boolean>;
  nextOverpass?: OverpassWindow;
  onToggle: (layerId: string) => void;
}) {
  return (
    <section className="panel layer-panel">
      <h2>Layers</h2>
      {layers.map(({ id, label, icon: Icon }) => (
        <label className="layer-row" key={id}>
          <input checked={enabledLayers[id]} onChange={() => onToggle(id)} type="checkbox" />
          <Icon size={16} />
          <span>{label}</span>
        </label>
      ))}
      {nextOverpass && (
        <div className="overpass">
          <span>Next overpass</span>
          <strong>{new Date(nextOverpass.start).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</strong>
        </div>
      )}
    </section>
  );
}
