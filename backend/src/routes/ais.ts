import type { Hono } from "hono";
import { WebSocket } from "ws";
import type { AisVessel, BBox } from "@ipb/shared";
import { sourceTracker } from "../lib/sourceTracker.js";
import { parseBbox } from "../lib/bbox.js";

/**
 * AISStream WebSocket proxy.
 *
 * AISStream forbids direct browser connections (CORS + key exposure). We connect
 * server-side, filter to the requested bbox, and expose the latest vessel
 * positions via a simple polled REST endpoint. For the demo this is plenty —
 * a richer SSE/WebSocket push can be added post-MVP.
 */

interface VesselRecord {
  vessel: AisVessel;
  receivedAt: number;
}

class AisStore {
  private byMmsi = new Map<number, VesselRecord>();
  private maxAgeMs = 1000 * 60 * 15; // 15 minutes

  upsert(v: AisVessel) {
    this.byMmsi.set(v.mmsi, { vessel: v, receivedAt: Date.now() });
  }

  list(bbox?: BBox): AisVessel[] {
    const now = Date.now();
    const out: AisVessel[] = [];
    for (const [mmsi, rec] of this.byMmsi) {
      if (now - rec.receivedAt > this.maxAgeMs) {
        this.byMmsi.delete(mmsi);
        continue;
      }
      const [lon, lat] = rec.vessel.position.geometry.coordinates;
      if (!bbox || (lon >= bbox[0] && lon <= bbox[2] && lat >= bbox[1] && lat <= bbox[3])) {
        out.push(rec.vessel);
      }
    }
    return out;
  }

  size() {
    return this.byMmsi.size;
  }
}

const store = new AisStore();

/** Connect to AISStream and feed `store`. Auto-reconnects with backoff. */
function startAisStream() {
  const apiKey = process.env.API_KEY_MARITIME;
  if (!apiKey) {
    console.warn("[ais] API_KEY_MARITIME not set; AIS stream disabled");
    sourceTracker.mark("aisstream", "unavailable", "API_KEY_MARITIME missing in env");
    return;
  }

  let backoffMs = 1000;
  const connect = () => {
    const ws = new WebSocket("wss://stream.aisstream.io/v0/stream");

    ws.on("open", () => {
      // Worldwide subscription; bbox-filter on read.
      // AISStream requires a BoundingBoxes array of [[lat1,lon1],[lat2,lon2]] pairs.
      const sub = {
        APIKey: apiKey,
        BoundingBoxes: [
          [
            [-90, -180],
            [90, 180],
          ],
        ],
        FilterMessageTypes: ["PositionReport", "ShipStaticData"],
      };
      ws.send(JSON.stringify(sub));
      backoffMs = 1000;
      console.log("[ais] connected to AISStream");
      sourceTracker.mark("aisstream", "available", "streaming");
    });

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          MessageType?: string;
          MetaData?: { MMSI: number; ShipName?: string; latitude?: number; longitude?: number };
          Message?: {
            PositionReport?: {
              UserID: number;
              Latitude: number;
              Longitude: number;
              Sog?: number;
              Cog?: number;
              TrueHeading?: number;
              NavigationalStatus?: number;
            };
            ShipStaticData?: { UserID: number; Name?: string; Type?: number };
          };
        };

        const pos = msg.Message?.PositionReport;
        if (pos && msg.MetaData) {
          store.upsert({
            mmsi: pos.UserID,
            shipName: msg.MetaData.ShipName?.trim(),
            position: {
              type: "Feature",
              properties: {},
              geometry: { type: "Point", coordinates: [pos.Longitude, pos.Latitude] },
            },
            speedKnots: pos.Sog,
            courseDeg: pos.Cog,
            headingDeg: pos.TrueHeading,
            navStatus: pos.NavigationalStatus,
            timestamp: new Date().toISOString(),
          });
        }
      } catch {
        // ignore malformed frames
      }
    });

    ws.on("close", () => {
      console.warn(`[ais] disconnected; reconnect in ${backoffMs}ms`);
      sourceTracker.mark("aisstream", "partial", "reconnecting");
      setTimeout(connect, backoffMs);
      backoffMs = Math.min(backoffMs * 2, 30_000);
    });

    ws.on("error", (err) => {
      console.error("[ais] error:", err.message);
      sourceTracker.mark("aisstream", "partial", err.message);
    });
  };
  connect();
}

export function registerAisRoutes(app: Hono) {
  startAisStream();

  app.get("/api/ais/vessels", (c) => {
    const bbox = parseBbox(c.req.query("bbox")) ?? undefined;
    const vessels = store.list(bbox);
    return c.json({
      vessels,
      bbox,
      totalCached: store.size(),
      retrievedAt: new Date().toISOString(),
    });
  });
}
