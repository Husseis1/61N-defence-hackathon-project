# IPB OSINT MVP

Interactive Intelligence Preparation of the Battlefield prototype for the 61N Defence Hackathon.

## What To Run

Use the MVP applications in `apps/`:

```text
apps/api/   FastAPI backend
apps/web/   React + Cesium frontend
```

The repository also contains older top-level `backend/` and `frontend/` folders. They are not the startup path for the current MVP branch.

## Requirements

- Python 3.10+
- Node.js 20+
- npm

## Quick Start

### 1. Create local environment config

From the repo root:

```bash
cp .env.example .env
```

The default file is enough for local startup:

```env
VITE_API_BASE_URL=http://localhost:8000
CESIUM_ION_TOKEN=
LLM_PROVIDER=heuristic
```

`CESIUM_ION_TOKEN` is optional because the app uses OpenStreetMap imagery by default. `LLM_PROVIDER=heuristic` keeps the mission chat usable without an external model API key.

### 2. Start the API

In terminal 1:

```bash
cd apps/api
python3 -m venv .venv-api
source .venv-api/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Check:

```text
http://localhost:8000/health
```

### 3. Start the web app

In terminal 2:

```bash
cd apps/web
npm install
npm run dev
```

Open the URL printed by Vite, usually:

```text
http://localhost:5173
```

If that port is already busy, Vite automatically chooses the next free port.

## Docker

From the repo root:

```bash
docker compose up --build
```

Then open:

```text
http://localhost:5173
```

## Useful Commands

Frontend checks:

```bash
cd apps/web
npm test
npm run build
```

Backend checks:

```bash
cd apps/api
source .venv-api/bin/activate
pytest
```

## Troubleshooting

- Blank page after switching branches: stop old Vite servers and open the exact URL printed by the current `npm run dev` command.
- Frontend loads but data is missing: confirm `http://localhost:8000/health` returns `{"status":"ok"}`.
- `uvicorn: command not found`: activate `apps/api/.venv-api` first.
- No globe imagery: confirm your browser can reach OpenStreetMap tile servers.

## Current MVP Features

- Cesium globe with AOI layers
- Finland AOI presets
- Satellite positions and overpass windows
- Mission-planning chat flow
- Heuristic plan generation with map annotations
