# Uplift Backend

Minimal FastAPI scaffold for Part C. Requires Python 3.11 or newer; the agreed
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

See `.env.example` for the planned integration variables. No `.env` auto-loading
is implemented. Set variables in the PowerShell process before starting Uvicorn:

```powershell
$env:CORS_ALLOWED_ORIGINS = "http://localhost:5173"
$env:MODEL_BASE_URL = "http://localhost:8001"
```

`CORS_ALLOWED_ORIGINS` accepts comma-separated origins and defaults to
`http://localhost:5173`. `MODEL_BASE_URL` and `DATABASE_URL` are reserved for
future integration and are not consumed by the scaffold yet. Never commit real
credentials or `.env` files.

## Tests

```powershell
.\.venv\Scripts\python.exe -m pytest
```

## Current Scope

Only application creation, generated documentation, and configurable CORS are
implemented. No business routes (including `/api/v1/health`), shared API error
handlers, database integration, model calls, mock service, or Docker setup exist
yet. The generated OpenAPI schema is not the complete agreed backend contract.

Before implementing endpoints, read the agreed guide, both OpenAPI files, and
fixtures in the repository's local `tai-lieu` directory. Those reference documents
and the root agent/handoff notes are intentionally ignored by Git; keep your own
local copies available when working on another machine.
