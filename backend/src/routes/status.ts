import type { Hono } from "hono";
import type { DataSourceStatus } from "@ipb/shared";
import { sourceTracker } from "../lib/sourceTracker.js";

export function registerStatusRoutes(app: Hono) {
  app.get("/api/status", (c) => {
    const sources: DataSourceStatus[] = sourceTracker.snapshot();
    return c.json({ sources, generatedAt: new Date().toISOString() });
  });
}
