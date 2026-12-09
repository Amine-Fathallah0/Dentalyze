# CI/CD Design

Status: approved, 2026-12-09.

## Goal

Every pull request and every push to `main` is checked automatically: backend tests, frontend lint and build, and a Docker image build. Commits on `main` and release tags publish Docker images to GitHub Container Registry (GHCR), so the whole stack runs with `docker compose up` and no manual setup beyond a `.env` file and the YOLO weights.

Deployment to a live host is out of scope.

## Starting point (before this work)

- No GitHub Actions workflows.
- `npm run build` fails: `chartDataAvailable` is undefined in `front-end/src/pages/DentistDashboard.tsx`.
- `npm run lint` reports 43 errors.
- `python manage.py test dentapp` crashes because `dentapp/tests.py` and the `dentapp/tests/` package share a name, so the auth tests in `tests.py` never run.
- 3 analysis tests mock `YOLOInferenceService.infer_and_overlay`, but the task now calls `infer_and_overlay_with_mask`, so they fail.
- Migrations match the models (`makemigrations --check` passes) and the tests need Postgres but not Redis.

## Part 1: baseline fixes

CI must start green, so these land first, one commit each:

1. Move `pcdental/dentapp/tests.py` to `pcdental/dentapp/tests/test_auth.py`.
2. Update the 3 stale tests to mock `infer_and_overlay_with_mask`, which returns `(detections, overlay_bytes, mask_bytes, label_map)`.
3. Fix the undefined `chartDataAvailable` in `DentistDashboard.tsx`, based on what the surrounding code intends.
4. Fix all 43 ESLint errors with real types and code changes. No blanket `eslint-disable`. Any fix that would change behaviour is flagged for review instead of guessed.
5. Split Python requirements: `requirements-base.txt` holds everything except `ultralytics`; `requirements.txt` becomes `-r requirements-base.txt` plus `ultralytics`. `pip install -r requirements.txt` still installs everything. CI installs only the base file, because the tests mock YOLO and `ultralytics` is imported lazily, so CI skips PyTorch.

## Part 2: Docker images and compose

### Backend image: `pcdental/Dockerfile` (build context: repo root)

- Base `python:3.12-slim-trixie`, plus `libgl1` and `libglib2.0-0t64` for OpenCV (the package is named `libglib2.0-0t64` on Debian 13).
- CPU-only PyTorch from the PyTorch CPU index (`torch==2.11.0`, `torchvision==0.26.0`, the versions the local venv runs), then `requirements.txt`.
- No weights in the image. `YOLO_MODEL_PATH` defaults to `<app>/models/yolov8m-seg.pt`, which compose mounts from `./pcdental/models`.
- `collectstatic` at build time. WhiteNoise middleware (already a dependency) is added to `settings.py` when `DEBUG` is off, so Daphne serves `/admin/` static files in Docker while local development stays unchanged.
- Runs as a non-root user that owns `media/` and `logs/`.
- Default command: `migrate --noinput`, then Daphne on `0.0.0.0:8000`. The worker reuses the image with a Celery command.
- A root `.dockerignore` keeps `.env`, weights, media, logs, virtualenvs, `node_modules` and `.git` out of the build context.

### Frontend image: `front-end/Dockerfile` (build context: `front-end/`)

- Node 24 stage (`node:24-alpine`): `npm ci`, `npm run build`.
- `nginx:stable-alpine` serves `dist/` with a fallback to `index.html` for React Router routes.
- The API URL stays hardcoded to `http://localhost:8000`, which matches the compose setup.

### `docker-compose.yml`

| Service | Image | Notes |
|---|---|---|
| `redis` | `redis:7-alpine` | Unchanged. `docker compose up -d redis` still works for local development. |
| `postgres` | `postgres:16-alpine` | Named volume, healthcheck. No published port, so it doesn't clash with a local Postgres on 5432. Credentials default to `dentalyze` and can be overridden with environment variables. |
| `backend` | `ghcr.io/amine-fathallah0/dentalyze-backend:latest` (+ `build:`) | Port 8000. Reads `pcdental/.env` for `SECRET_KEY` and `API_KEY`. Compose overrides DB and Redis hosts and disables the HTTPS-only settings for plain-HTTP localhost. Shares the `media` volume. |
| `worker` | same backend image | Celery with concurrency 1. Shares `media`, mounts `./pcdental/models` read-only. |
| `frontend` | `ghcr.io/amine-fathallah0/dentalyze-frontend:latest` (+ `build:`) | Served on `localhost:5173`, which matches the backend's default CORS origin. |

Usage: `docker compose up --build` builds locally; `docker compose pull` then `docker compose up` uses published images.

GHCR may create packages as private on first publish. The repository owner switches them to public once in the package settings if others should pull without logging in.

## Part 3: GitHub Actions

### `.github/workflows/ci.yml` (entry point)

Triggers: pull requests to `main`, pushes to `main`, `v*` tags, manual dispatch. No path filter, so it always runs.

1. `changes`: `dorny/paths-filter` decides which parts changed. Tag pushes and manual runs count as everything changed.
   - backend: `pcdental/**`, `requirements*.txt`, `.dockerignore`, `.github/workflows/backend.yml`, `.github/workflows/ci.yml`
   - frontend: `front-end/**`, `.github/workflows/frontend.yml`, `.github/workflows/ci.yml`
2. `backend`: calls `backend.yml` if backend changed.
3. `frontend`: calls `frontend.yml` if frontend changed.
4. `CI summary`: always runs. Fails if any job above failed or was cancelled; passes if they passed or were skipped. This is the single check to mark as required in branch protection.

A new push to the same PR cancels the run in progress. Default token permissions are read-only.

### `.github/workflows/backend.yml` (reusable: `workflow_call` + `workflow_dispatch`)

- `test`: Ubuntu, `postgres:16-alpine` and `redis:7-alpine` services (notifications send to the Redis channel layer with no fallback), Python 3.12 with pip cache, install `requirements-base.txt`, generate a throwaway `SECRET_KEY`, then `manage.py check`, `makemigrations --check --dry-run`, `manage.py test dentapp`.
- `image`: needs `test`. Buildx with the GitHub Actions cache. Pull requests and manual runs build without pushing (images push only on `push` events). `main` pushes `latest` and `sha-<short sha>`. Tag `vX.Y.Z` pushes `X.Y.Z`. Only this job gets `packages: write`.

### `.github/workflows/frontend.yml` (reusable: `workflow_call` + `workflow_dispatch`)

- `check`: Node 24 with npm cache, `npm ci`, `npm run lint`, `npm run build`.
- `image`: same pattern as the backend, producing `dentalyze-frontend`.

Only official `actions/*` and `docker/*` actions plus `dorny/paths-filter`, referenced by major version. No secrets beyond `GITHUB_TOKEN`.

## Documentation

README gets CI badges, a "Run with Docker" section and an updated Testing section.

## Out of scope

Live deployment, Dependabot, changes to repository settings or branch protection, a configurable API URL.

## Manual steps for the repository owner

1. After the first green run, add `CI summary` as a required status check for `main`.
2. Optionally make the two GHCR packages public.
