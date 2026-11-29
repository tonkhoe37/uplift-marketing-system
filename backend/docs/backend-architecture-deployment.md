# Backend, Architecture, and Deployment Report

## 1. Scope and Ownership

The system supports offline customer incentive allocation using Uplift Modeling.
The backend implements Part C of the agreed team specification. It validates and
persists candidate batches and campaigns, requests predictions from a separately
maintained Model Service, selects customers under an absolute or percentage
budget, preserves allocation history, and provides approval and CSV export.

The Model owner trains and evaluates models offline. The frontend owner builds
the interface. The backend neither trains models nor calculates evaluation
metrics or changes prediction scores. Predicted uplift is not realized revenue,
and this application does not issue real vouchers.

## 2. Architecture

```text
Frontend :5173 -> Backend :8080 /api/v1/* -> Model Service :8001 /v1/*
                       |
                       v
                 PostgreSQL 16 :5432
```

The backend uses Python 3.11, FastAPI, SQLAlchemy, Alembic, and httpx. PostgreSQL
persists creation-time results so viewing historical allocations does not depend
on the model currently loaded. Docker Compose provides an independent development
stack with PostgreSQL, backend, and an explicitly marked mock Model Service.

Environment variables separate deployment settings from application code:
`DATABASE_URL`, `MODEL_BASE_URL`, and `CORS_ALLOWED_ORIGINS`. The frontend calls
only the backend. In Compose the model hostname is `model`, and the database
hostname is `postgres`; localhost inside a container is that container itself.

## 3. REST Interface and Dashboard Data

All business paths have the `/api/v1` prefix. The agreed contract has 14 operations:

| Operation | Purpose |
| --- | --- |
| GET /health | Backend, database, and Model connectivity/readiness |
| GET /config | Dynamic feature schema, methods, treatment, defaults, limits |
| POST /candidate-batches | Validate and persist a candidate batch |
| GET /candidate-batches | List candidate batches |
| GET /candidate-batches/{batch_id} | Read a candidate batch |
| POST /campaigns | Create a campaign with treatment and budget |
| GET /campaigns | List campaigns |
| GET /campaigns/{campaign_id} | Read a campaign |
| POST /allocations | Predict, rank, select, and persist an allocation |
| GET /allocations | Filtered allocation history, newest first |
| GET /allocations/{allocation_id} | Read the stored result |
| POST /allocations/{allocation_id}/approve | Idempotent approval |
| GET /allocations/{allocation_id}/export | Export all or selected customers |
| GET /evaluation | Pass through offline evaluation from the Model Service |

Dashboard data comes from these operations rather than an additional invented
statistics API. Allocation detail supplies selected counts, effective budget,
selected-score statistics, full customer results, and prediction metadata.
`/evaluation` supplies the Model owner's evaluation report without backend
recalculation or reinterpretation.

Every API error uses `{"error":{"code":...,"message":...,"details":...}}` with
the contract's non-success HTTP status. This includes framework parsing,
validation, routing, media-type, and unhandled errors. Technical exceptions must
not expose credentials or internal stack traces to clients.

## 4. Persistence Design

The schema separates five entities:

| Entity | Persisted responsibility |
| --- | --- |
| Candidate batch | Name, feature schema version, UTC creation time |
| Batch customer | Batch relationship, exact customer ID, eligibility, JSON features, input position |
| Campaign | Name, description, treatment, absolute/percentage budget, UTC creation time |
| Allocation | Campaign/batch references, method and resolved variant, seed, model/schema versions, score type, mock marker, budget and statistics, creation/approval metadata |
| Allocation result | Allocation/customer association, original order, double-precision score/probabilities, rank, selected flag, reason |

Customer identifiers remain strings with their original case, whitespace, and
leading zeros. Input position is stored explicitly rather than relying on database
row order. Scores use double precision and are not rounded during storage or
export. JSON features preserve null values for model imputation.

Alembic manages schema revisions; application startup does not call `create_all`
to silently modify the production schema. Docker backend startup applies approved
migrations before starting Uvicorn. The named PostgreSQL volume survives service
restarts. Deleting volumes or altering existing data requires explicit approval.

## 5. Validation and Allocation Flow

1. Validate method, variant, strict integer seed, and budget. Reject numeric strings
   and booleans where numeric features are required. Validate all customers,
   including ineligible customers; enforce exact-ID uniqueness and a 5,000-row cap.
2. Load campaign and batch and verify the current feature schema version. Features
   are discovered from Model info rather than hardcoded sample names.
3. Select eligible customers for prediction, preserving their input order. Send
   chunks of at most 1,000 with `expected_feature_schema_version`, using a 30-second
   timeout per call.
4. Check prediction count, IDs/order, metadata, finite scores, method-specific
   ranges, and probabilities before accepting a chunk. Do not change model scores.
5. Resolve `k_effective` from the absolute budget or
   `max(1, ceil(eligible_count * k_pct / 100))`.
6. Sort by descending score and then ascending exact customer ID using Python
   character-code ordering. Uplift selects only strictly positive scores; other
   methods select at most the effective budget without the positive-score rule.
7. Set rank only on selected customers. Preserve original order in `all_customers`
   and rank order in `selected_customers`. Ineligible customers have null prediction
   fields. Use the agreed selected, not_eligible, score_not_positive, and below_top_k
   reasons.
8. Compute selected-score statistics, then persist the complete result as `draft`
   in one transaction. Failed prediction runs do not save partial allocations.

Approval changes status and approval timestamp only; repeated approval preserves
the original timestamp. CSV export reads persisted results, not fresh predictions.
The all-customer CSV has `customer_id,eligible,score,p_treated,p_control,rank,selected,reason`;
the selected CSV has `rank,customer_id,score`. Nulls become empty cells and booleans
are lowercase `true`/`false`.

### Owner-Approved Edge Policies

The owner approved these backend policies during implementation; they do not
silently amend the shared contract documents:
- Zero eligible customers: HTTP 400 `INVALID_REQUEST_PARAM`; no prediction request
  and no saved allocation.
- A failed chunk aborts the whole run. No automatic retry, cache, fallback, or
  partial allocation is used. Valid model errors are forwarded unchanged.
- Model version, resolved variant, or prediction metadata changing across chunks
  makes the result invalid: HTTP 502 `MODEL_BAD_RESPONSE`, without saving allocation.

The team should incorporate these policies into a future jointly approved shared
specification update if required for cross-component documentation.

## 6. Deployment and Integration

From the repository root, configure ignored `.env` files as described in the
backend README, then build/start the integrated stack:

```powershell
docker compose up -d --build --wait
```

The backend listens on 8080; PostgreSQL on 5432; the Model Service on 8001.
Development ports are bound to localhost. Database credentials must not be committed.
Use URL-safe development passwords, or URL-encode credentials in `DATABASE_URL`.
Stop services without deleting the volume using `docker compose down`.

### Real Model Integration

The Model Service is built via `backend/Dockerfile.model-integration` using the
repository root context, preserving the unchanged `model_service` application,
modules, and contracts while installing dependencies matching the trained artifact
requirements (scikit-learn 1.7.2, joblib 1.5.2, numpy 2.3.4, pandas 2.3.3, scipy 1.16.2).
Trained artifacts are mounted read-only from `./model_service/artifacts` to `/app/artifacts:ro`.
The service exposes `/health`, `/v1/info`, `/v1/predict`, and `/v1/evaluation`.

Within Docker Compose, `MODEL_BASE_URL` is configured to `http://model:8001`.
A separate mock service under `mock-model` remains available for lightweight offline
testing. Switching between real and mock models requires only changing `MODEL_BASE_URL`
or the Compose service definition, without any backend code modifications.

### Frontend Handoff

The frontend must use `VITE_API_BASE_URL=http://localhost:8080` in local development.
Its owner supplies frontend source and Dockerfile, including Vite build arguments.
A browser uses a host-reachable URL, not the Compose service hostname. Add the
frontend service only when those deliverables are available and ownership is
coordinated. Do not generate a substitute production frontend under backend scope.

## 7. Verification and Limitations

Actual validation outcomes belong in the handoff and delivery summary. A written
test case is not evidence that it has passed. Tests should cover tie ordering,
strict validation, ineligible/null behavior, 53 customers at 20 percent, prediction
chunk boundaries, invalid upstream data, persistence, approval idempotency, and CSV.

No real trained model or frontend was supplied with this backend work. End-to-end
real-system verification remains dependent on those team deliverables. All mock
scores and evaluation fixtures are development-only and must not appear as real
experimental evidence in the project report. Report limitations include anonymous
features, lack of cost data, offline-only evaluation, and dataset-specific effects.
