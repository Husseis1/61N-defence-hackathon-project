import type { MissionBrief, MissionPlan, OverpassWindow } from "../types";
import { LayerPanel } from "./LayerPanel";
import { MissionChat } from "./MissionChat";

export function LeftSidebar({
  brief,
  plan,
  onSend,
  enabledLayers,
  nextOverpass,
  onToggle,
}: {
  brief: MissionBrief;
  plan?: MissionPlan;
  onSend: (message: string) => Promise<string>;
  enabledLayers: Record<string, boolean>;
  nextOverpass?: OverpassWindow;
  onToggle: (layerId: string) => void;
}) {
  return (
    <aside className="sidebar left-sidebar">
      <MissionChat brief={brief} plan={plan} onSend={onSend} />
      <LayerPanel enabledLayers={enabledLayers} nextOverpass={nextOverpass} onToggle={onToggle} />
    </aside>
  );
}
