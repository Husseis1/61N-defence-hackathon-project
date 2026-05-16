# Deployment

## Backend on Render

1. Create a new Web Service from this repository.
2. Use `apps/api` as the root directory.
3. Select `Docker` as the language/runtime.
4. Select the free instance type.
5. Add any live AI provider secrets you want to use, such as `OPENAI_API_KEY`.
6. Deploy. The service will expose `/health`, `/api/*`, and `/docs`.

## Frontend on Vercel

1. Import the same repository.
2. Set the project root to `apps/web`.
3. Add `VITE_API_BASE_URL` pointing at the Render backend URL.
4. Add `CESIUM_ION_TOKEN` only if you want Cesium ion terrain/assets.
5. Deploy.

## Free-tier behavior

- Vercel is suitable for the static frontend.
- Render free web services sleep after inactivity, so the first API request after idle can be slow.
- The prototype is stateless; no persistent disk or database is required.
