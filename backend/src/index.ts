import { config as loadDotenv } from "dotenv";
import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

// Load .env from the repo root (one level above backend/).
const __dirname = dirname(fileURLToPath(import.meta.url));
loadDotenv({ path: resolve(__dirname, "../../.env") });
loadDotenv({ path: resolve(__dirname, "../.env"), override: false });

// Make Node.js fetch() respect HTTP_PROXY / NO_PROXY.
import { EnvHttpProxyAgent, setGlobalDispatcher } from "undici";

const proxyUrl =
  process.env.HTTPS_PROXY ||
  process.env.https_proxy ||
  process.env.HTTP_PROXY ||
  process.env.http_proxy;
if (proxyUrl) {
  process.env.HTTP_PROXY = proxyUrl;
  process.env.HTTPS_PROXY = proxyUrl;
}
if (!process.env.NO_PROXY && !process.env.no_proxy) {
  process.env.NO_PROXY = "localhost,127.0.0.1,::1";
} else {
  const existing = process.env.NO_PROXY ?? process.env.no_proxy ?? "";
  if (!existing.includes("localhost")) {
    process.env.NO_PROXY = `${existing},localhost,127.0.0.1,::1`;
  }
}
setGlobalDispatcher(new EnvHttpProxyAgent());
if (proxyUrl) console.log(`[proxy] Using ${proxyUrl} for outbound requests`);

import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { logger } from "hono/logger";
import { registerAisRoutes } from "./routes/ais.js";
import { registerCellTowerRoutes } from "./routes/celltowers.js";
import { registerChatRoutes } from "./routes/chat.js";
import { registerChokepointRoutes } from "./routes/chokepoints.js";
import { registerDigiroadRoutes } from "./routes/digiroad.js";
import { registerLightRoutes } from "./routes/light.js";
import { registerMcooRoutes } from "./routes/mcoo.js";
import { registerOsmRoutes } from "./routes/osm.js";
import { registerPopulationRoutes } from "./routes/population.js";
import { registerSatelliteRoutes } from "./routes/satellite.js";
import { registerStatusRoutes } from "./routes/status.js";
import { registerWeatherRoutes } from "./routes/weather.js";

const app = new Hono();

app.use("*", logger());
app.use("*", cors({ origin: "*" }));

app.get("/api", (c) =>
  c.json({
    name: "IPB Automation Backend",
    version: "0.1.0",
    status: "ok",
    endpoints: [
      "/api/health",
      "/api/status",
      "/api/osm",
      "/api/weather",
      "/api/light",
      "/api/ais",
      "/api/satellite",
      "/api/population",
      "/api/mcoo",
      "/api/digiroad",
      "/api/chokepoints",
      "/api/celltowers",
    ],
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
