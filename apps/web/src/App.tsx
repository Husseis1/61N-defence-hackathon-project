import { useEffect, useMemo, useState } from "react";

import { getAois, getLayers, getSatellites, sendChat } from "./api";
import { Globe } from "./components/Globe";
import { LeftSidebar } from "./components/LeftSidebar";
import { RightSidebar } from "./components/RightSidebar";
import type { AOI, GeoFeature, MissionBrief, MissionPlan, OverpassWindow, SatellitePosition } from "./types";

const defaultLayers = {
  terrain: false,
  weather: false,
  infrastructure: false,
  telecom: false,
  demographics: false,
  satellites: false,
};

export function App() {
  const [aois, setAois] = useState<AOI[]>([]);
  const [selectedAoiId, setSelectedAoiId] = useState("lapland");
  const [layers, setLayers] = useState<Record<string, GeoFeature[]>>({});
  const [satellites, setSatellites] = useState<SatellitePosition[]>([]);
  const [overpasses, setOverpasses] = useState<OverpassWindow[]>([]);
  const [brief, setBrief] = useState<MissionBrief>({});
  const [plan, setPlan] = useState<MissionPlan>();
  const [enabledLayers, setEnabledLayers] = useState<Record<string, boolean>>(defaultLayers);

  const selectedAoi = useMemo(
    () => aois.find((aoi) => aoi.id === selectedAoiId),
    [aois, selectedAoiId],
  );

  useEffect(() => {
    getAois().then(setAois);
  }, []);

  useEffect(() => {
    getLayers(selectedAoiId).then(setLayers);
    getSatellites(selectedAoiId).then((payload) => {
      setSatellites(payload.positions);
      setOverpasses(payload.overpasses);
    });
  }, [selectedAoiId]);

  async function handleSend(message: string) {
    const response = await sendChat(message, selectedAoiId, brief);
    setBrief(response.brief);
    if (response.plan) setPlan(response.plan);
    return response.reply;
  }

  return (
    <main className="app-shell">
      <header className="topbar">
        <strong>IPB OSINT</strong>
        <select value={selectedAoiId} onChange={(event) => setSelectedAoiId(event.target.value)}>
          {aois.map((aoi) => (
            <option key={aoi.id} value={aoi.id}>
              {aoi.name}
            </option>
          ))}
        </select>
      </header>

      <LeftSidebar
        brief={brief}
        plan={plan}
        onSend={handleSend}
        enabledLayers={enabledLayers}
        nextOverpass={overpasses[0]}
        onToggle={(layerId) =>
          setEnabledLayers((current) => ({ ...current, [layerId]: !current[layerId] }))
        }
      />

      <section className="map-stage">
        <Globe
          aoi={selectedAoi}
          layers={layers}
          satellites={satellites}
          mapActions={plan?.map_actions ?? []}
          enabledLayers={enabledLayers}
        />
      </section>

      <RightSidebar aoi={selectedAoi} layers={layers} satellites={satellites} overpasses={overpasses} plan={plan} />
    </main>
  );
}
