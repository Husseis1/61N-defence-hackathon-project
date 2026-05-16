# Deployment

Recommended setup:

- Entire application: Render web service

The active application lives in `frontend/`, `backend/`, and `shared/`. The
older `apps/` prototype is not the deployment target for this repo anymore.

## 1. Before you deploy

1. Rotate any real API keys that have been shared outside your machine.
2. Copy `.env.example` to `.env` for local work.
3. Keep `.env` out of Git. Add production secrets through the hosting dashboards.

Required backend variables:

- `API_KEY_MARITIME`
- `API_KEY_MML`
- `API_KEY_N2YO`
- `API_KEY_OPENCELL`
- `CONFIDENTIALMIND_BASE_URL`
- `CONFIDENTIALMIND_API_KEY`
- `CONFIDENTIALMIND_MODEL`

## 2. Deploy the whole app on Render

1. Push this repository to GitHub.
2. In Render, choose `New` -> `Blueprint` and connect the repository.
3. Render will read the root `render.yaml` and create `ipb-automation`.
4. Add the real backend secret values when Render asks for unsynced variables.
5. Deploy and wait for `/api/health` to return `{"status":"ok", ...}`.

The Render build runs from the monorepo root, builds `frontend/`, then builds
`backend/`. In production the backend serves `frontend/dist`, so the UI and API
share one public domain and no frontend deployment is needed.

The production blueprint uses ConfidentialMind's OpenAI-compatible model
endpoint. Set `CONFIDENTIALMIND_BASE_URL` to the endpoint root without a
trailing `/v1`, `CONFIDENTIALMIND_API_KEY` to the bearer token, and
`CONFIDENTIALMIND_MODEL` to one of the model ids returned by the endpoint's
`/v1/models` route.

## 3. Free-tier behavior

- Render free web services can spin down when idle, so the first API request
  after inactivity can be slower.
- This app is stateless, so it does not require a database or persistent disk.
