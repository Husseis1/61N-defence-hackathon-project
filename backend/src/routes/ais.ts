import type { Hono } from "hono";
import { WebSocket } from "ws";
import type { AisTrackPoint, AisVessel, BBox } from "@ipb/shared";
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
  track: AisTrackPoint[];
}

class AisStore {
  private byMmsi = new Map<number, VesselRecord>();
  private staticData = new Map<number, Pick<AisVessel, "shipName" | "shipType" | "destination">>();
  private maxAgeMs = 1000 * 60 * 15; // 15 minutes
  private maxTrackPoints = 48;

  upsert(v: AisVessel) {
    const staticData = this.staticData.get(v.mmsi);
    const previous = this.byMmsi.get(v.mmsi);
    const [lon, lat] = v.position.geometry.coordinates;
    const track = appendTrackPoint(previous?.track ?? [], { lon, lat, timestamp: v.timestamp }, this.maxTrackPoints);
    this.byMmsi.set(v.mmsi, {
      vessel: {
        ...v,
        shipName: v.shipName ?? staticData?.shipName,
        shipType: v.shipType ?? staticData?.shipType,
        destination: v.destination ?? staticData?.destination,
      },
      receivedAt: Date.now(),
      track,
    });
  }

  upsertStaticData(mmsi: number, data: Pick<AisVessel, "shipName" | "shipType" | "destination">) {
    this.staticData.set(mmsi, data);
    const existing = this.byMmsi.get(mmsi);
    if (existing) {
      this.byMmsi.set(mmsi, {
        ...existing,
        vessel: {
          ...existing.vessel,
          shipName: data.shipName ?? existing.vessel.shipName,
          shipType: data.shipType ?? existing.vessel.shipType,
          destination: data.destination ?? existing.vessel.destination,
        },
      });
    }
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
        out.push({ ...rec.vessel, track: rec.track });
      }
    }
    return out;
  }

  size() {
    return this.byMmsi.size;
  }
}

const store = new AisStore();

function appendTrackPoint(track: AisTrackPoint[], point: AisTrackPoint, maxTrackPoints: number): AisTrackPoint[] {
  const last = track[track.length - 1];
  if (last && last.lon === point.lon && last.lat === point.lat && last.timestamp === point.timestamp) {
    return track;
  }
  return [...track, point].slice(-maxTrackPoints);
}

function cleanAisText(value: string | undefined): string | undefined {
  const cleaned = value?.replace(/@+$/g, "").trim();
  return cleaned || undefined;
}

const AIS_RETRY_MAX_MS = 30_000;
const AIS_RATE_LIMIT_COOLDOWN_MS = 5 * 60_000;
let socket: WebSocket | null = null;
let requestedBbox: BBox | undefined;
let subscribedBbox: BBox | undefined;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let backoffMs = 1000;
let cooldownUntil = 0;
let connecting = false;

function sameBbox(a?: BBox, b?: BBox): boolean {
  return Boolean(a && b && a.every((value, index) => value === b[index]));
}

function subscriptionMessage(apiKey: string, bbox: BBox) {
  const [minLon, minLat, maxLon, maxLat] = bbox;
  return {
    APIKey: apiKey,
    BoundingBoxes: [
      [
        [minLat, minLon],
        [maxLat, maxLon],
      ],
    ],
    FilterMessageTypes: ["PositionReport", "ShipStaticData"],
  };
}

function scheduleReconnect() {
  if (!requestedBbox || reconnectTimer) return;
  const now = Date.now();
  const delay = Math.max(backoffMs, cooldownUntil - now, 0);
  console.warn(`[ais] disconnected; reconnect in ${delay}ms`);
  if (cooldownUntil > now) {
    sourceTracker.mark("aisstream", "unavailable", "rate limited by AISStream");
  } else {
    sourceTracker.mark("aisstream", "partial", "reconnecting");
  }
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectAisStream();
  }, delay);
  backoffMs = Math.min(backoffMs * 2, AIS_RETRY_MAX_MS);
}

function connectAisStream() {
  const apiKey = process.env.API_KEY_MARITIME;
  if (!apiKey) {
    console.warn("[ais] API_KEY_MARITIME not set; AIS stream disabled");
    sourceTracker.mark("aisstream", "unavailable", "API_KEY_MARITIME missing in env");
    return;
  }
  if (!requestedBbox || connecting || socket || Date.now() < cooldownUntil) return;

  connecting = true;
  const ws = new WebSocket("wss://stream.aisstream.io/v0/stream");
  socket = ws;

  ws.on("open", () => {
    if (!requestedBbox) return;
    ws.send(JSON.stringify(subscriptionMessage(apiKey, requestedBbox)));
    subscribedBbox = requestedBbox;
    backoffMs = 1000;
    connecting = false;
    console.log(`[ais] connected to AISStream for bbox ${requestedBbox.join(",")}`);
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
          ShipStaticData?: { UserID: number; Name?: string; Type?: number; Destination?: string };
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

      const staticData = msg.Message?.ShipStaticData;
      if (staticData) {
        store.upsertStaticData(staticData.UserID, {
          shipName: staticData.Name?.trim(),
          shipType: staticData.Type,
          destination: cleanAisText(staticData.Destination),
        });
      }
    } catch {
      // ignore malformed frames
    }
  });

  ws.on("unexpected-response", (_req, response) => {
    response.resume();
    if (socket === ws) socket = null;
    subscribedBbox = undefined;
    connecting = false;
    if (response.statusCode === 429) {
      cooldownUntil = Date.now() + AIS_RATE_LIMIT_COOLDOWN_MS;
      sourceTracker.mark("aisstream", "unavailable", "rate limited by AISStream");
      console.warn("[ais] AISStream rate limited this key; cooling down for 300000ms");
    } else {
      sourceTracker.mark("aisstream", "partial", `AISStream HTTP ${response.statusCode}`);
    }
    scheduleReconnect();
  });

  ws.on("close", () => {
    if (socket === ws) socket = null;
    subscribedBbox = undefined;
    connecting = false;
    scheduleReconnect();
  });

  ws.on("error", (err) => {
    console.error("[ais] error:", err.message);
    sourceTracker.mark("aisstream", "partial", err.message);
  });
}

function ensureAisStream(bbox?: BBox) {
  if (!bbox) return;
  requestedBbox = bbox;

  if (socket?.readyState === WebSocket.OPEN && !sameBbox(subscribedBbox, bbox)) {
    const apiKey = process.env.API_KEY_MARITIME;
    if (!apiKey) return;
    socket.send(JSON.stringify(subscriptionMessage(apiKey, bbox)));
    subscribedBbox = bbox;
    console.log(`[ais] updated AISStream bbox to ${bbox.join(",")}`);
    return;
  }

  connectAisStream();
}

export function registerAisRoutes(app: Hono) {
  app.get("/api/ais/vessels", (c) => {
    const bbox = parseBbox(c.req.query("bbox")) ?? undefined;
    ensureAisStream(bbox);
    const vessels = store.list(bbox);
    return c.json({
      vessels,
      bbox,
      totalCached: store.size(),
      retrievedAt: new Date().toISOString(),
    });
  });
}
