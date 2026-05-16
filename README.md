# IPB Automation — 61N Defence Hackathon

Automated **Intelligence Preparation of the Battlefield** using open-source data.

Given a geographic area and timeframe, the tool retrieves, processes, and
visualizes operationally relevant open-source data on an interactive map +
dashboard. Designed for the three Finland target regions (Archipelago Sea,
North Karelia, Lapland) and generalizable to any AO worldwide.

## Stack

- **Frontend** — React + Vite + TypeScript, MapLibre GL JS v4, deck.gl v9, Zustand
- **Backend** — Node.js 22, Hono, TypeScript
- **Shared** — TS workspace package with types & region presets
- **Base map** — OpenFreeMap (no token). **Classic map** = flat 2D; **3D terrain** = same style with MapLibre `raster-dem` terrain, optional fog, and an oblique camera (header toggle). Stronger DEM exaggeration is a sidebar checkbox when 3D mode is on.
- **Data sources (MVP)** — OSM Overpass, Open-Meteo, SunCalc, AISStream
- **Deploy target** — one Render web service serving both frontend and backend.

## Layout

```
backend/    Hono API server (REST + AIS WebSocket proxy)
frontend/   React + MapLibre + deck.gl UI
shared/     Shared TypeScript types and region presets
output/     Doctrine extractions and summary
resources/  Challenge brief and API references
scripts/    Utilities (PDF -> markdown converter)
```

## Quick start

```bash
# from repo root, in WSL
source ~/.nvm/nvm.sh && nvm use 22

pnpm install
pnpm dev          # runs frontend (5173) + backend (3001) in parallel
```

Open http://localhost:5173. The frontend dev server proxies `/api/*` to the backend on port 3001. Use the header **Classic map** / **3D terrain** control to switch between flat MapLibre and MapLibre with 3D terrain components (DEM + fog + pitch).

## Environment

Place secrets in `.env` at **repo root**. The backend loads them via `dotenv`. The Vite dev server is configured (`frontend/vite.config.ts` `envDir: ".."`) so the **same** `.env` is used for any frontend variables prefixed with `VITE_` (none required for the map).

```
VITE_API_BASE_URL=http://localhost:3001
API_KEY_MARITIME=...   # AISStream API key (server-side only)
API_KEY_MML=...        # optional: MML road data; app falls back to OSM roads without it
API_KEY_N2YO=...       # optional: live satellite tracking
API_KEY_OPENCELL=...   # optional: OpenCellID tower data
CONFIDENTIALMIND_BASE_URL=... # model endpoint base URL, without trailing `/v1`
CONFIDENTIALMIND_API_KEY=...  # bearer token for the endpoint
CONFIDENTIALMIND_MODEL=...    # model id returned by the endpoint's `/v1/models`
```

For convenience, the backend also accepts the ConfidentialMind starter repo's
original `BASE_URL`, `API_KEY`, and `MODEL_NAME` variable names as aliases.

`.env` is gitignored. Secrets never reach the browser for backend-only keys.

The app works without optional keys by using open-data fallbacks where available;
AISStream and N2YO remain disabled until their keys are configured. Mission chat
uses ConfidentialMind's OpenAI-compatible model endpoint; if the three
`CONFIDENTIALMIND_*` values are absent, the backend falls back to its built-in
deterministic planning response.

Deployment instructions are in [infra/deployment.md](infra/deployment.md).

## What's wired up

- MapLibre + OpenFreeMap basemap; optional **3D terrain** mode (global DEM tiles + `setTerrain`, atmosphere fog when supported, oblique view)
- deck.gl overlays on the map
- Region presets (Archipelago Sea / North Karelia / Lapland), one-click switch
- OSM Overpass: roads, bridges, key facilities, land use
- Open-Meteo 5-day forecast with operational threshold flagging (drone wind, visibility, frozen-ground mobility, etc.)
- SunCalc light & illumination table (BMCT / EECT / moon phase)
- AISStream live maritime layer (server-proxied)
- Source transparency panel (live status per data source)
- Operational impact summaries (not just raw data)

## Roadmap (next)

1. AO polygon drawing tool + custom-area workflow
2. MML / Väylä Finland-specific integrations (terrain DEM, bridge load capacity)
3. Mobility / MCOO classification overlay
4. Chokepoint detection (graph betweenness on road network)
5. Satellite overpass windows (N2YO once key obtained)
6. Population density heatmap (deck.gl HeatmapLayer + WorldPop/StatFi)

## Doctrine reference

Built against the IPB process defined in:

- USMC **MCRP 2-10B.1** (July 2023)
- US Army **ATP 2-01.3** (Jan 2021 C1)

Doctrine extractions and a hackathon-aligned synthesis are in [output/](output/).

---

## PDF utility (legacy)

A small Python helper for converting PDFs to Markdown (used to extract the
doctrine references):

```bash
python scripts/convert_pdf.py /path/to/input.pdf /path/to/output_dir
```
