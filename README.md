# IPB OSINT Prototype MVP

Finland-focused, stateless prototype for automated Intelligence Preparation of the Battlespace using public OSINT inputs.

## What is included

- `apps/web`: React + TypeScript + CesiumJS client
- `apps/api`: FastAPI backend with normalized geospatial endpoints, satellite calculations, and a provider-agnostic mission planner
- `infra`: deployment notes and host configuration
- `docker-compose.yml`: one-command local environment

The existing PDF helper remains available in `convert_pdf.py`.

## Quick start

Start the full stack:
   ```bash
   docker compose up --build
   ```

Open the app at `http://localhost:5173`.

The API runs at `http://localhost:8000`, with docs at `http://localhost:8000/docs`.

## Local development without Docker

Backend:
```bash
cd apps/api
python3 -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```

Frontend:
```bash
cd apps/web
npm install
npm run dev
```

## Environment

Required for a live hosted Mission AI provider:
- `LLM_PROVIDER`
- provider-specific key, for example `OPENAI_API_KEY`

Optional:
- `CESIUM_ION_TOKEN`
- `N2YO_API_KEY`
- `OPENCELLID_API_KEY`
- `NLS_API_KEY`

The MVP uses public-first sources and fixture fallbacks, so optional keys are not required to run the demo locally.
For live provider credentials, copy `.env.example` to `.env` and start with:
```bash
docker compose --env-file .env up --build
```

## Deployment

- Frontend: Vercel, configured by `apps/web/vercel.json`
- Backend: Render, configured by `render.yaml`

Render free services spin down after 15 minutes of inactivity, so the first request after idle may take longer while the API wakes up.

See [infra/deployment.md](infra/deployment.md) for the exact hosted setup.
