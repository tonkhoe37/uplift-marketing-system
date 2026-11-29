# Uplift Backend

FastAPI backend for Part C. Requires Python 3.11 or newer; the agreed
project runtime is Python 3.11. Run the following commands in PowerShell from
this directory.

## Setup

```powershell
py -3.11 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -e ".[dev]"
```

## Run

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8080 --reload
```

Open http://localhost:8080/docs for Swagger UI or
http://localhost:8080/openapi.json for the scaffold schema.

## Configuration

The application and Alembic load `backend/.env` automatically; existing process
variables take precedence. See `.env.example` and the database setup below.
You can also set variables in PowerShell before starting Uvicorn:

```powershell
$env:CORS_ALLOWED_ORIGINS = "http://localhost:5173"
$env:MODEL_BASE_URL = "http://localhost:8001"
```

`CORS_ALLOWED_ORIGINS` accepts comma-separated origins and defaults to
`http://localhost:5173`. `DATABASE_URL` is required when the application starts.
`MODEL_BASE_URL` is reserved for future integration. Never commit real credentials
or `.env` files.

## Docker Compose Integration

The root `docker-compose.yml` runs PostgreSQL 16, backend, and the Model Service
integrated via `backend/Dockerfile.model-integration`. The Model Service mounts
`./model_service/artifacts:/app/artifacts:ro` and serves the trained X5 RetailHero models
and evaluation report on port 8001. On a fresh
checkout, copy the root `.env.example` to `.env` and set a strong
`POSTGRES_PASSWORD`. Copy `backend/.env.example` to `backend/.env`, replacing the
password placeholder in `DATABASE_URL` with the same password, URL-encoded.
Local files have already been generated on this development machine; do not
overwrite them. The root `.env` configures Compose; `backend/.env` configures the
host-run backend. Both files are ignored by Git.

Run from the repository root:

```powershell
docker compose up -d --build
docker compose ps
```

PostgreSQL is bound only to `127.0.0.1:5432`; database/user default to `uplift`.
The Model Service is bound to `127.0.0.1:8001`. The backend is bound to `127.0.0.1:8080`.
Data is stored in a Docker named volume. Stop without deleting data using
`docker compose down` (or `docker compose stop`). Do not run `docker compose down -v` unless the
owner explicitly authorizes deleting the database. Changing environment passwords
after initialization does not change existing PostgreSQL role passwords.

The backend creates a SQLAlchemy engine/session factory during application
lifespan and disposes the pool on shutdown. Connections are lazy; starting the
application alone does not prove database readiness. Sessions are available via
`app.database.get_session` and roll back uncommitted work when closed; future
write operations must explicitly commit their approved transactions.

From `backend`, check Alembic connectivity without applying migrations:

```powershell
.\.venv\Scripts\python.exe -m alembic current
```

Alembic uses `DATABASE_URL` and shared SQLAlchemy metadata. Apply the approved
schema before starting the host-run backend:

```powershell
.\.venv\Scripts\python.exe -m alembic upgrade head
```

When the backend runs in Compose, its database hostname is `postgres`, not
`127.0.0.1`. The backend Docker entrypoint applies migrations before Uvicorn.

## Integrated Development Stack

Run from the repository root (requires Docker Desktop running):

```powershell
docker compose up -d --build --wait
docker compose ps
```

Swagger: http://localhost:8080/docs. Backend health: http://localhost:8080/api/v1/health.
The bundled model on port 8001 is **MOCK**, not a trained model. Its fixtures are
included in `mock-model` so the ignored `tai-lieu` directory is not a build dependency.

To use the real Model Service, change the root `.env` `MODEL_BASE_URL` to its
container-reachable URL and run `docker compose up -d --force-recreate backend`.
For a host-run service in Docker Desktop use `http://host.docker.internal:8001`.
The backend requires no code change. A local host-run backend uses its own
`backend/.env` `MODEL_BASE_URL` instead. Real-model verification is still required.

The approved zero-eligible policy returns 400 `INVALID_REQUEST_PARAM` without
calling prediction or saving an allocation. Chunk failures abort the entire run
without partial saves or automatic retry/fallback; inconsistent chunk metadata
returns 502 `MODEL_BAD_RESPONSE`. These local decisions need team coordination
before any shared contract update.

## Tests

```powershell
.\.venv\Scripts\python.exe -m pytest
```

To include the read-only PostgreSQL connection test while Docker is running:

```powershell
$env:RUN_DATABASE_TESTS = "1"
.\.venv\Scripts\python.exe -m pytest -q
Remove-Item Env:RUN_DATABASE_TESTS
```

## Delivery Scope

The backend implements the agreed 14 operations, persisted allocation history,
strict validation, Top-K, approval, CSV export, and Model Service integration.
Dashboard data uses the existing `/config`, `/allocations`, and `/evaluation`
contracts; no extra statistics endpoint is introduced. See
`docs/backend-architecture-deployment.md` for the report chapter and integration
handoff. Actual validation outcomes are recorded in the session handoff.

The frontend and real trained Model Service must be supplied by their respective
owners. This repository's mock integration is not evidence of model quality or
full real-system readiness.

Before implementing endpoints, read the agreed guide, both OpenAPI files, and
fixtures in the repository's local `tai-lieu` directory. Those reference documents
and the root agent/handoff notes are intentionally ignored by Git; keep your own
local copies available when working on another machine.
