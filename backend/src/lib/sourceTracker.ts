import type { DataSourceStatus, SourceStatus } from "@ipb/shared";

/**
 * In-memory tracker for the explainability requirement (source transparency panel).
 * Records the result of every external API call so the UI can show which sources
 * succeeded, failed, or required a fallback for the current AO.
 */
class SourceTracker {
  private state = new Map<string, DataSourceStatus>();

  register(meta: Omit<DataSourceStatus, "status" | "lastUpdated"> & { status?: SourceStatus }) {
    const existing = this.state.get(meta.id);
    this.state.set(meta.id, {
      ...meta,
      status: meta.status ?? existing?.status ?? "unavailable",
      lastUpdated: existing?.lastUpdated,
    });
  }

  mark(id: string, status: SourceStatus, message?: string, fallbackUsed?: string) {
    const existing = this.state.get(id);
    if (!existing) {
      console.warn(`[sourceTracker] unknown source: ${id}`);
      return;
    }
    this.state.set(id, {
      ...existing,
      status,
      message,
      fallbackUsed,
      lastUpdated: new Date().toISOString(),
    });
  }

  get(id: string): DataSourceStatus | undefined {
    return this.state.get(id);
  }

  snapshot(): DataSourceStatus[] {
    return [...this.state.values()];
  }
}

export const sourceTracker = new SourceTracker();

// Register all known sources up front so the transparency panel always shows them,
// even before any request has been made.
sourceTracker.register({
  id: "osm-overpass",
  name: "OpenStreetMap (Overpass API)",
  category: "infrastructure",
});
sourceTracker.register({
  id: "open-meteo",
  name: "Open-Meteo (weather)",
  category: "weather",
});
sourceTracker.register({
  id: "aisstream",
  name: "AISStream Maritime",
  category: "maritime",
});
sourceTracker.register({
  id: "suncalc",
  name: "SunCalc (astronomical)",
  category: "satellite",
  status: "available",
});

sourceTracker.register({
  id: "n2yo",
  name: "N2YO Satellite Tracking",
  category: "satellite",
});
sourceTracker.register({
  id: "worldpop",
  name: "WorldPop + OSM (population density)",
  category: "demographics",
});
sourceTracker.register({
  id: "mcoo-analysis",
  name: "MCOO Terrain Analysis (elevation + land cover)",
  category: "terrain",
});
sourceTracker.register({
  id: "openfreemap",
  name: "OpenFreeMap (base tiles)",
  category: "basemap",
  status: "available",
});
sourceTracker.register({
  id: "fmi-open-data",
  name: "FMI Open Data (Finland weather)",
  category: "weather",
});
sourceTracker.register({
  id: "stat-fi",
  name: "Statistics Finland (population)",
  category: "demographics",
});
sourceTracker.register({
  id: "vayla-digiroad",
  name: "MML Topographic DB + OSM (Finnish roads & bridges)",
  category: "infrastructure",
});
sourceTracker.register({
  id: "chokepoint-analysis",
  name: "Chokepoint Detection (betweenness centrality)",
  category: "infrastructure",
});
sourceTracker.register({
  id: "opencellid",
  name: "OpenCellID (cell tower locations)",
  category: "telecom",
});
sourceTracker.register({
  id: "osm-roads",
  name: "OpenStreetMap Roads (global fallback)",
  category: "infrastructure",
});
sourceTracker.register({
  id: "digitraffic-marine",
  name: "Digitraffic Marine (Baltic AIS fallback)",
  category: "maritime",
});
