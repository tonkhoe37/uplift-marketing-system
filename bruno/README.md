# Uplift Marketing System - Bruno API Collection

Bruno collection for automated testing and verification of all **14 backend operations** defined in `tai-lieu/openapi-backend.yaml` and **4 Model Service operations** defined in `tai-lieu/openapi-model.yaml`.

## Overview

- **Backend Port**: `8080` (`http://localhost:8080/api/v1/*` via `{{baseUrl}}`)
- **Model Service Port**: `8001` (`http://localhost:8001/*` via `{{modelBaseUrl}}`)
- **Environment**: `environments/local.bru` (`baseUrl: http://localhost:8080`, `modelBaseUrl: http://localhost:8001`, no secrets)
- **Workflow**: Automated response scripts capture runtime IDs (`feature_schema_version`, `treatment_id`, `batch_id`, `campaign_id`, `allocation_id`, `initial_approved_at`) for the backend, and isolated variables (`model_feature_schema_version`, `model_service_version`) for the Model Service.
- **Contract Fidelity**: Validates HTTP status codes, JSON response wrappers (`items` arrays for lists), standard error envelopes (`error: {code, message, details}`), CSV export schemas, and raw model prediction score types.

---

## 14 Backend Operations Matrix

| Op # | OpenAPI operationId | HTTP Method & Path | Bruno Request File | Description / Wrapper |
|---|---|---|---|---|
| **B01** | `health` | `GET /api/v1/health` | `01-system/01-health.bru` | System, DB, & model service health |
| **B02** | `getConfig` | `GET /api/v1/config` | `01-system/02-config.bru` | Dynamic features, treatment, & limits |
| **B03** | `createCandidateBatch` | `POST /api/v1/candidate-batches` | `02-candidate-batches/03-create-batch.bru` | Batch ingestion (8 sample customers) |
| **B04** | `listCandidateBatches` | `GET /api/v1/candidate-batches` | `02-candidate-batches/04-list-batches.bru` | List wrapper `{ items: [...] }` |
| **B05** | `getCandidateBatch` | `GET /api/v1/candidate-batches/{{batch_id}}` | `02-candidate-batches/05-get-batch.bru` | Batch detail (metadata only, no raw features) |
| **B06** | `createCampaign` | `POST /api/v1/campaigns` | `03-campaigns/06-create-campaign.bru` | Campaign setup with treatment & budget |
| **B07** | `listCampaigns` | `GET /api/v1/campaigns` | `03-campaigns/07-list-campaigns.bru` | List wrapper `{ items: [...] }` |
| **B08** | `getCampaign` | `GET /api/v1/campaigns/{{campaign_id}}` | `03-campaigns/08-get-campaign.bru` | Campaign detail by ID |
| **B09** | `createAllocation` | `POST /api/v1/allocations` | `04-allocations/09-create-allocation.bru` | Uplift Top-K scoring & selection (status: draft) |
| **B10** | `listAllocations` | `GET /api/v1/allocations` | `04-allocations/10-list-allocations.bru` | List wrapper `{ items: [...] }` |
| *(Extra)* | `listAllocations` | `GET /api/v1/allocations?campaign_id=...` | `04-allocations/11-list-allocations-filtered.bru` | History filter by `campaign_id` and `batch_id` |
| **B11** | `getAllocation` | `GET /api/v1/allocations/{{allocation_id}}` | `04-allocations/12-get-allocation.bru` | Full detail, selection results & customer order |
| **B12** | `approveAllocation` | `POST /api/v1/allocations/{{allocation_id}}/approve` | `04-allocations/13-approve-allocation.bru` | Status transitions to `approved`, sets `approved_at` |
| *(Extra)* | `approveAllocation` | `POST /api/v1/allocations/{{allocation_id}}/approve` | `04-allocations/14-approve-allocation-idempotent.bru` | Idempotent approval check (`approved_at` unchanged) |
| **B13** | `exportAllocation` | `GET /api/v1/allocations/{{allocation_id}}/export?scope=all` | `04-allocations/15-export-csv-all.bru` | CSV export (8 customers, input order) |
| *(Extra)* | `exportAllocation` | `GET /api/v1/allocations/{{allocation_id}}/export?scope=selected` | `04-allocations/16-export-csv-selected.bru` | CSV export (3 selected customers, rank order) |
| **B14** | `getEvaluation` | `GET /api/v1/evaluation` | `05-evaluation/17-evaluation.bru` | Pass-through model evaluation metrics |

---

## Model Service Operations Matrix (`07-model-service/`)

| Op # | OpenAPI operationId | HTTP Method & Path | Bruno Request File | Description / Prediction Mode |
|---|---|---|---|---|
| **M01** | `modelHealth` | `GET /health` | `07-model-service/24-model-health.bru` | Model Service liveness and readiness |
| **M02** | `modelInfo` | `GET /v1/info` | `07-model-service/25-model-info.bru` | Model metadata, schema version, & supported methods |
| **M03** | `modelPredict` | `POST /v1/predict` | `07-model-service/26-model-predict-random.bru` | Random priority baseline scoring (`score_type: random_priority`) |
| **M03** | `modelPredict` | `POST /v1/predict` | `07-model-service/27-model-predict-response.bru` | Response conversion scoring (`score_type: conversion_probability`) |
| **M03** | `modelPredict` | `POST /v1/predict` | `07-model-service/28-model-predict-uplift-s-learner.bru` | Uplift delta scoring via S-Learner (`score_type: uplift_probability_delta`) |
| **M03** | `modelPredict` | `POST /v1/predict` | `07-model-service/29-model-predict-uplift-t-learner.bru` | Uplift delta scoring via T-Learner (`score_type: uplift_probability_delta`) |
| **M04** | `modelEvaluation` | `GET /v1/evaluation` | `07-model-service/30-model-evaluation.bru` | Direct offline evaluation report (AUUC, Qini curves) |

---

## Focused Validation Errors (`06-errors/`)

| Test File | Method & Path | Expected Status | Error Code | Tested Constraint |
|---|---|---|---|---|
| `18-error-duplicate-customer.bru` | `POST /api/v1/candidate-batches` | `422` | `DUPLICATE_CUSTOMER_ID` | Rejection of duplicate customer IDs |
| `19-error-empty-customers.bru` | `POST /api/v1/candidate-batches` | `422` | `EMPTY_CUSTOMERS` | Non-empty customer array required |
| `20-error-invalid-treatment.bru` | `POST /api/v1/campaigns` | `400` | `INVALID_TREATMENT` | Must match model treatment ID |
| `21-error-invalid-budget.bru` | `POST /api/v1/campaigns` | `400` | `INVALID_BUDGET` | Disallow setting both `k` and `k_pct` |
| `22-error-invalid-variant.bru` | `POST /api/v1/allocations` | `400` | `INVALID_VARIANT` | Variant not permitted on `random` method |
| `23-error-not-found.bru` | `GET /api/v1/candidate-batches/...` | `404` | `NOT_FOUND` | Missing entity lookup returns standard error |

---

## Execution Order & Dynamic Variable Flow

The collection is numbered sequentially (`seq: 1` through `seq: 30`) and designed to be run in natural order (via Bruno Runner or CLI):

### Part 1: Backend Workflow (`seq: 1`–`seq: 17`)
1. **`01-system/01-health.bru`**: Verifies backend, PostgreSQL, and Model Service health (`status: ok`, `database: ok`, `reachable: true`, `ready: true`).
2. **`01-system/02-config.bru`**: Queries `/api/v1/config`. Its `script:post-response` dynamically captures:
   - `treatment_id` (e.g., `"T1"`)
   - `feature_schema_version` (e.g., `"criteo-v1"`)
   - `model_version` (e.g., `"criteo-s-lr-20261125"`)
3. **`02-candidate-batches/03-create-batch.bru`**: Posts 8 sample customers (`C001`–`C008`) matching `tai-lieu/examples/candidate_batch_request.json`. Tests null feature preservation for imputation (`f3: null`) and eligibility tracking (`C003` is ineligible). Captures `batch_id`.
4. **`02-candidate-batches/04-list-batches.bru` & `05-get-batch.bru`**: Verify listing and detail retrieval with `{{batch_id}}`. Confirms raw features are excluded from batch metadata.
5. **`03-campaigns/06-create-campaign.bru`**: Creates a campaign using `{{treatment_id}}` and budget `k=3`. Captures `campaign_id`.
6. **`03-campaigns/07-list-campaigns.bru` & `08-get-campaign.bru`**: Verify listing and detail retrieval with `{{campaign_id}}`.
7. **`04-allocations/09-create-allocation.bru`**: Submits an allocation request for `{{campaign_id}}` and `{{batch_id}}` using method `uplift` and variant `default`. Verifies initial status is `draft`, selects top 3 positive uplift customers, and captures `allocation_id`.
8. **`04-allocations/10-list-allocations.bru` & `11-list-allocations-filtered.bru`**: Verify history listing and query-filter isolation by `campaign_id` & `batch_id`.
9. **`04-allocations/12-get-allocation.bru`**: Verifies persisted allocation detail, customer selection, and original input customer order.
10. **`04-allocations/13-approve-allocation.bru` & `14-approve-allocation-idempotent.bru`**: Approve the allocation, capture `initial_approved_at`, and re-approve to verify idempotent behavior (`approved_at` timestamp remains unchanged).
11. **`04-allocations/15-export-csv-all.bru` & `16-export-csv-selected.bru`**: Validate CSV outputs:
    - `scope=all`: Verifies CSV schema `customer_id,eligible,score,p_treated,p_control,rank,selected,reason`, 9 lines total, preserving original input order (`C001`..`C008`).
    - `scope=selected`: Verifies CSV schema `rank,customer_id,score`, 4 lines total, preserving selection rank order (1, 2, 3).
12. **`05-evaluation/17-evaluation.bru`**: Validates pass-through evaluation metrics (`auuc`, `qini_curves`, `quality_checks`, `diagnostics`) from Model Service.

### Part 2: Backend Error Handling (`seq: 18`–`seq: 23`)
13. **`06-errors/*`**: Validates standard 400, 404, and 422 error envelopes without altering application state.

### Part 3: Model Service Direct Operations (`seq: 24`–`seq: 30`)
14. **`07-model-service/24-model-health.bru`**: Queries `{{modelBaseUrl}}/health` directly, asserting `status: ok` and `ready: true`.
15. **`07-model-service/25-model-info.bru`**: Queries `{{modelBaseUrl}}/v1/info`, capturing `model_feature_schema_version` and `model_service_version` without colliding with backend variables.
16. **`07-model-service/26-model-predict-random.bru` through `29-model-predict-uplift-t-learner.bru`**: Tests the 4 prediction modes:
    - `random`: Verifies `score_type: "random_priority"`, finite score, null `p_treated`/`p_control`.
    - `response`: Verifies `score_type: "conversion_probability"`, finite probability, null `p_treated`/`p_control`.
    - `uplift` with `s_learner`: Verifies `score_type: "uplift_probability_delta"`, delta score, and non-null `p_treated`/`p_control`.
    - `uplift` with `t_learner`: Verifies `score_type: "uplift_probability_delta"`, delta score, and non-null `p_treated`/`p_control`.
17. **`07-model-service/30-model-evaluation.bru`**: Directly queries `{{modelBaseUrl}}/v1/evaluation` for raw model evaluation artifacts.

---

## Sample Data Fixtures & Limitations

- **Backend Mock Fixtures vs. Real Model Fixtures**:
  - The backend candidate batch fixture (`03-create-batch.bru`) was established using mock synthetic features (`f0` through `f11` normalized values and schema version `MOCK-fs-1` / `criteo-v1`).
  - The direct Model Service predict requests (`26` through `29`) use authentic Criteo v2.1 dataset candidate feature values extracted from `model_service/artifacts/demo_candidates.csv` (`KH000001` through `KH000003`) matching schema version `criteo-v1`.
- **Null Feature Imputation**: Both backend and Model Service accept `null` for feature values (e.g. `"f3": null`), preserving missing features for internal model imputation without rejecting the payload or coercing to `0`.
- **Stateless Model Predictions**: Unlike backend allocation endpoints which perform database writes, Model Service `/v1/predict` calls are completely stateless and read-only; no database records are generated.

---

## Data Policy & Persistent Side Effects

- **Persistent Backend Mutations**: Mutating backend POST requests (`03-create-batch.bru`, `06-create-campaign.bru`, `09-create-allocation.bru`, and `13-approve-allocation.bru`) perform real database writes in PostgreSQL tables (`batches`, `batch_customers`, `campaigns`, `allocations`, `allocation_results`).
- **No Delete/Reset Endpoints**: The backend OpenAPI specification deliberately omits DELETE or RESET endpoints. Every execution of the collection appends new records.
- **Run Isolation**: The filtered history test (`11-list-allocations-filtered.bru`) demonstrates how to query allocations specifically for the newly generated `campaign_id` and `batch_id`, isolating current run results from previous runs.
- **Approval Transition**: Approving an allocation in step 13 mutates its status from `draft` to `approved` and records `approved_at`. Step 14 confirms idempotency without timestamp drift.

---

## Environment & Secrets Policy

- Environment file: `environments/local.bru`:
  - `baseUrl`: `http://localhost:8080` (Backend API root)
  - `modelBaseUrl`: `http://localhost:8001` (Model Service root)
- No private secrets or credentials: the Bruno collection and its environment files contain only non-sensitive local development URLs and test identifiers. Local PostgreSQL and Model Service credentials remain exclusively in local environment variables and are never committed.

---

## How to Run

### In Bruno GUI

1. Open the Bruno desktop application.
2. Click **Open Collection** and select the `bruno/` directory from this repository.
3. In the top-right environment selector, choose **local** (`environments/local.bru`).
4. Click the collection menu `...` -> **Run** to execute the entire collection in order.

### In Bruno CLI

If `@usebruno/cli` is installed:

```powershell
# Navigate into collection directory and run against local environment without auto-installing
Set-Location bruno
npx --no-install @usebruno/cli run --env local
```

*Note on Windows*: If `localhost` experiences IPv6 DNS resolution latency, set `baseUrl: http://127.0.0.1:8080` and `modelBaseUrl: http://127.0.0.1:8001` in `environments/local.bru`.
