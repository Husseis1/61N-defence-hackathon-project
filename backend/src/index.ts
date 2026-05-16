import { config as loadDotenv } from "dotenv";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { existsSync, readFileSync } from "node:fs";
// Load .env from the repo root (one level above backend/).
const __dirname = dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: resolve(__dirname, "../../.env") });
loadDotenv({ path: resolve(__dirname, "../.env"), override: false });

import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { registerOsmRoutes } from "./routes/osm.js";
import { registerWeatherRoutes } from "./routes/weather.js";
import { registerLightRoutes } from "./routes/light.js";
import { registerAisRoutes } from "./routes/ais.js";
import { registerSatelliteRoutes } from "./routes/satellite.js";
import { registerPopulationRoutes } from "./routes/population.js";
import { registerMcooRoutes } from "./routes/mcoo.js";
import { registerDigiroadRoutes } from "./routes/digiroad.js";
import { registerChokepointRoutes } from "./routes/chokepoints.js";
import { registerCellTowerRoutes } from "./routes/celltowers.js";
import { registerStatusRoutes } from "./routes/status.js";
import { registerChatRoutes } from "./routes/chat.js";

const app = new Hono();

app.use("*", logger());
app.use("*", cors({ origin: "*" }));

app.get("/api", (c) =>
  c.json({
    name: "IPB Automation Backend",
    version: "0.1.0",
    status: "ok",
    endpoints: ["/api/health", "/api/status", "/api/osm", "/api/weather", "/api/light", "/api/ais", "/api/satellite", "/api/population", "/api/mcoo", "/api/digiroad", "/api/chokepoints", "/api/celltowers"],
  }),
);

app.get("/api/health", (c) => c.json({ status: "ok", time: new Date().toISOString() }));

registerStatusRoutes(app);
registerChatRoutes(app);
registerOsmRoutes(app);
registerWeatherRoutes(app);
registerLightRoutes(app);
registerAisRoutes(app);
registerSatelliteRoutes(app);
registerPopulationRoutes(app);
registerMcooRoutes(app);
registerDigiroadRoutes(app);
registerChokepointRoutes(app);
registerCellTowerRoutes(app);

const frontendDist = resolve(__dirname, "../../frontend/dist");
const frontendIndex = resolve(frontendDist, "index.html");
if (existsSync(frontendIndex)) {
  const indexHtml = readFileSync(frontendIndex, "utf8");
  app.use("*", serveStatic({ root: frontendDist }));
  app.get("*", (c) => c.html(indexHtml));
}

const port = Number(process.env.PORT ?? 3001);
serve({ fetch: app.fetch, port }, (info) => {
  console.log(`[ipb-backend] listening on http://localhost:${info.port}`);
});

export default app;
