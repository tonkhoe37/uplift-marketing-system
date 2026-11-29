import csv
import io
import math
from unittest.mock import AsyncMock, patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.errors import ApiError
from app.model_client import model_request as real_model_request
from conftest import make_valid_customer


def setup_campaign_and_batch(client: TestClient, num_customers: int = 4, eligible_count: int | None = None,
                             ids: list[str] | None = None, treatment_id: str = "T_MOCK") -> tuple[str, str]:
    if ids is not None:
        customers = [make_valid_customer(cid, eligible=True) for cid in ids]
    else:
        if eligible_count is None:
            eligible_count = num_customers
        customers = [
            make_valid_customer(f"C_{i:04d}", eligible=(i < eligible_count))
            for i in range(num_customers)
        ]

    batch_res = client.post("/api/v1/candidate-batches", json={"name": "Alloc Batch", "customers": customers})
    assert batch_res.status_code == 201
    batch_id = batch_res.json()["batch_id"]

    camp_res = client.post("/api/v1/campaigns", json={
        "name": "Alloc Campaign",
        "treatment_id": treatment_id,
        "budget": {"k": 2, "k_pct": None},
    })
    assert camp_res.status_code == 201
    campaign_id = camp_res.json()["campaign_id"]

    return campaign_id, batch_id


def test_allocation_tie_breaking(client: TestClient):
    # Equal-score IDs C2, C10, c1, C1 with k=2 select C1, C10
    # In python character code ordering: 'C1' < 'C10' < 'C2' < 'c1'
    campaign_id, batch_id = setup_campaign_and_batch(client, ids=["C2", "C10", "c1", "C1"])

    alloc_payload = {
        "campaign_id": campaign_id,
        "batch_id": batch_id,
        "method": "response",
        "budget": {"k": 2, "k_pct": None},
        "seed": 42,
    }

    # Patch model prediction so all 4 customers receive exact equal score
    async def mock_predict(client_arg, method, path, payload=None):
        if path == "/v1/predict":
            return {
                "model_version": "mock-2026.11.20",
                "feature_schema_version": "MOCK-fs-1",
                "method": "response",
                "variant": None,
                "score_type": "conversion_probability",
                "scores": [
                    {"customer_id": c["customer_id"], "score": 0.5, "p_treated": None, "p_control": None}
                    for c in payload["customers"]
                ],
            }
        return await real_model_request(client_arg, method, path, payload)

    with patch("app.api.model_request", side_effect=mock_predict):
        response = client.post("/api/v1/allocations", json=alloc_payload)

    assert response.status_code == 201
    data = response.json()
    assert data["selected_count"] == 2

    # Selected customers must be C1 (rank 1) and C10 (rank 2)
    selected_ids = [c["customer_id"] for c in data["selected_customers"]]
    assert selected_ids == ["C1", "C10"]
    assert data["selected_customers"][0]["rank"] == 1
    assert data["selected_customers"][1]["rank"] == 2

    # All customers must preserve input order: C2, C10, c1, C1
    all_custs = data["all_customers"]
    assert [c["customer_id"] for c in all_custs] == ["C2", "C10", "c1", "C1"]
    assert all_custs[0]["customer_id"] == "C2" and not all_custs[0]["selected"] and all_custs[0]["reason"] == "below_top_k"
    assert all_custs[1]["customer_id"] == "C10" and all_custs[1]["selected"] and all_custs[1]["rank"] == 2
    assert all_custs[2]["customer_id"] == "c1" and not all_custs[2]["selected"] and all_custs[2]["reason"] == "below_top_k"
    assert all_custs[3]["customer_id"] == "C1" and all_custs[3]["selected"] and all_custs[3]["rank"] == 1


def test_allocation_uplift_non_positive_not_selected(client: TestClient):
    campaign_id, batch_id = setup_campaign_and_batch(client, ids=["POS1", "ZERO", "NEG1"])

    async def mock_predict(client_arg, method, path, payload=None):
        if path == "/v1/predict":
            return {
                "model_version": "mock-2026.11.20",
                "feature_schema_version": "MOCK-fs-1",
                "method": "uplift",
                "variant": "t_learner",
                "score_type": "uplift_probability_delta",
                "scores": [
                    {"customer_id": "POS1", "score": 0.15, "p_treated": 0.35, "p_control": 0.20},
                    {"customer_id": "ZERO", "score": 0.0, "p_treated": 0.20, "p_control": 0.20},
                    {"customer_id": "NEG1", "score": -0.10, "p_treated": 0.10, "p_control": 0.20},
                ],
            }
        return await real_model_request(client_arg, method, path, payload)

    with patch("app.api.model_request", side_effect=mock_predict):
        res = client.post("/api/v1/allocations", json={
            "campaign_id": campaign_id,
            "batch_id": batch_id,
            "method": "uplift",
            "budget": {"k": 3, "k_pct": None},
        })

    assert res.status_code == 201
    data = res.json()
    assert data["selected_count"] == 1
    assert [c["customer_id"] for c in data["selected_customers"]] == ["POS1"]

    cust_map = {c["customer_id"]: c for c in data["all_customers"]}
    assert cust_map["POS1"]["selected"] is True
    assert cust_map["POS1"]["reason"] == "selected"
    assert cust_map["ZERO"]["selected"] is False
    assert cust_map["ZERO"]["reason"] == "score_not_positive"
    assert cust_map["ZERO"]["rank"] is None
    assert cust_map["NEG1"]["selected"] is False
    assert cust_map["NEG1"]["reason"] == "score_not_positive"
    assert cust_map["NEG1"]["rank"] is None


def test_allocation_ineligible_customers_not_predicted(client: TestClient):
    # 2 eligible, 1 ineligible
    campaign_id, batch_id = setup_campaign_and_batch(client, num_customers=3, eligible_count=2)

    predicted_customers = []

    async def mock_predict(client_arg, method, path, payload=None):
        if path == "/v1/predict":
            predicted_customers.extend([c["customer_id"] for c in payload["customers"]])
            return {
                "model_version": "mock-2026.11.20",
                "feature_schema_version": "MOCK-fs-1",
                "method": "response",
                "variant": None,
                "score_type": "conversion_probability",
                "scores": [
                    {"customer_id": c["customer_id"], "score": 0.8, "p_treated": None, "p_control": None}
                    for c in payload["customers"]
                ],
            }
        return await real_model_request(client_arg, method, path, payload)

    with patch("app.api.model_request", side_effect=mock_predict):
        res = client.post("/api/v1/allocations", json={
            "campaign_id": campaign_id,
            "batch_id": batch_id,
            "method": "response",
            "budget": {"k": 2, "k_pct": None},
        })

    assert res.status_code == 201
    # Only eligible customers should have been sent to predict
    assert predicted_customers == ["C_0000", "C_0001"]
    assert "C_0002" not in predicted_customers

    data = res.json()
    ineligible = next(c for c in data["all_customers"] if c["customer_id"] == "C_0002")
    assert ineligible["eligible"] is False
    assert ineligible["score"] is None
    assert ineligible["p_treated"] is None
    assert ineligible["p_control"] is None
    assert ineligible["rank"] is None
    assert ineligible["selected"] is False
    assert ineligible["reason"] == "not_eligible"


def test_allocation_percentage_budget_calculation(client: TestClient):
    # 53 eligible customers with 20% budget gives k_effective = max(1, ceil(53 * 20 / 100)) = 11
    campaign_id, batch_id = setup_campaign_and_batch(client, num_customers=53, eligible_count=53)

    res = client.post("/api/v1/allocations", json={
        "campaign_id": campaign_id,
        "batch_id": batch_id,
        "method": "random",
        "budget": {"k": None, "k_pct": 20.0},
    })
    assert res.status_code == 201
    data = res.json()
    assert data["k_effective"] == 11
    assert data["selected_count"] == 11


def test_allocation_zero_eligible_rejected(client: TestClient):
    # Zero eligible customers in batch: 400 INVALID_REQUEST_PARAM
    campaign_id, batch_id = setup_campaign_and_batch(client, num_customers=5, eligible_count=0)

    res = client.post("/api/v1/allocations", json={
        "campaign_id": campaign_id,
        "batch_id": batch_id,
        "method": "uplift",
    })
    assert res.status_code == 400
    assert res.json()["error"]["code"] == "INVALID_REQUEST_PARAM"


def test_allocation_chunking_across_1000_customers(client: TestClient):
    # 1050 eligible customers -> chunk 1: 1000, chunk 2: 50
    campaign_id, batch_id = setup_campaign_and_batch(client, num_customers=1050, eligible_count=1050)

    chunk_sizes = []

    async def mock_predict(client_arg, method, path, payload=None):
        if path == "/v1/predict":
            chunk_sizes.append(len(payload["customers"]))
            return {
                "model_version": "mock-2026.11.20",
                "feature_schema_version": "MOCK-fs-1",
                "method": "response",
                "variant": None,
                "score_type": "conversion_probability",
                "scores": [
                    {"customer_id": c["customer_id"], "score": 0.5, "p_treated": None, "p_control": None}
                    for c in payload["customers"]
                ],
            }
        return await real_model_request(client_arg, method, path, payload)

    with patch("app.api.model_request", side_effect=mock_predict):
        res = client.post("/api/v1/allocations", json={
            "campaign_id": campaign_id,
            "batch_id": batch_id,
            "method": "response",
            "budget": {"k": 50, "k_pct": None},
        })

    assert res.status_code == 201
    assert chunk_sizes == [1000, 50]
    data = res.json()
    assert data["total_customers"] == 1050
    assert data["selected_count"] == 50


def test_allocation_chunk_failure_atomic_rollback(client: TestClient):
    # When chunk 2 fails, entire request aborts with error and no allocation is saved
    campaign_id, batch_id = setup_campaign_and_batch(client, num_customers=1050, eligible_count=1050)

    call_count = 0

    async def mock_predict(client_arg, method, path, payload=None):
        nonlocal call_count
        if path == "/v1/predict":
            call_count += 1
            if call_count == 2:
                raise ApiError(503, "MODEL_NOT_READY", "Model crashed on chunk 2")
            return {
                "model_version": "mock-2026.11.20",
                "feature_schema_version": "MOCK-fs-1",
                "method": "response",
                "variant": None,
                "score_type": "conversion_probability",
                "scores": [
                    {"customer_id": c["customer_id"], "score": 0.5, "p_treated": None, "p_control": None}
                    for c in payload["customers"]
                ],
            }
        return await real_model_request(client_arg, method, path, payload)

    with patch("app.api.model_request", side_effect=mock_predict):
        res = client.post("/api/v1/allocations", json={
            "campaign_id": campaign_id,
            "batch_id": batch_id,
            "method": "response",
            "budget": {"k": 10, "k_pct": None},
        })

    assert res.status_code == 503
    assert res.json()["error"]["code"] == "MODEL_NOT_READY"

    # Verify no partial allocation exists for this batch
    list_res = client.get(f"/api/v1/allocations?batch_id={batch_id}")
    assert list_res.status_code == 200
    assert list_res.json()["items"] == []


def test_allocation_metadata_change_between_chunks_rejected(client: TestClient):
    # When model version changes between chunks: 502 MODEL_BAD_RESPONSE
    campaign_id, batch_id = setup_campaign_and_batch(client, num_customers=1050, eligible_count=1050)

    call_count = 0

    async def mock_predict(client_arg, method, path, payload=None):
        nonlocal call_count
        if path == "/v1/predict":
            call_count += 1
            version = "mock-2026.11.20" if call_count == 1 else "mock-2026.11.21-CHANGED"
            return {
                "model_version": version,
                "feature_schema_version": "MOCK-fs-1",
                "method": "response",
                "variant": None,
                "score_type": "conversion_probability",
                "scores": [
                    {"customer_id": c["customer_id"], "score": 0.5, "p_treated": None, "p_control": None}
                    for c in payload["customers"]
                ],
            }
        return await real_model_request(client_arg, method, path, payload)

    with patch("app.api.model_request", side_effect=mock_predict):
        res = client.post("/api/v1/allocations", json={
            "campaign_id": campaign_id,
            "batch_id": batch_id,
            "method": "response",
            "budget": {"k": 10, "k_pct": None},
        })

    assert res.status_code == 502
    assert res.json()["error"]["code"] == "MODEL_BAD_RESPONSE"


def test_allocation_idempotent_approval(client: TestClient):
    campaign_id, batch_id = setup_campaign_and_batch(client, num_customers=4, eligible_count=4)

    create_res = client.post("/api/v1/allocations", json={
        "campaign_id": campaign_id,
        "batch_id": batch_id,
        "method": "random",
        "budget": {"k": 2, "k_pct": None},
    })
    assert create_res.status_code == 201
    alloc_id = create_res.json()["allocation_id"]
    assert create_res.json()["status"] == "draft"
    assert create_res.json()["approved_at"] is None

    # First approve
    appr1 = client.post(f"/api/v1/allocations/{alloc_id}/approve")
    assert appr1.status_code == 200
    data1 = appr1.json()
    assert data1["status"] == "approved"
    assert data1["approved_at"] is not None
    approved_time_1 = data1["approved_at"]

    # Second approve: idempotent, approved_at remains unchanged
    appr2 = client.post(f"/api/v1/allocations/{alloc_id}/approve")
    assert appr2.status_code == 200
    data2 = appr2.json()
    assert data2["status"] == "approved"
    assert data2["approved_at"] == approved_time_1


def test_allocation_csv_export(client: TestClient):
    campaign_id, batch_id = setup_campaign_and_batch(client, num_customers=5, eligible_count=3)

    create_res = client.post("/api/v1/allocations", json={
        "campaign_id": campaign_id,
        "batch_id": batch_id,
        "method": "random",
        "budget": {"k": 2, "k_pct": None},
    })
    alloc_id = create_res.json()["allocation_id"]

    # Export scope=all
    res_all = client.get(f"/api/v1/allocations/{alloc_id}/export?scope=all")
    assert res_all.status_code == 200
    assert "text/csv" in res_all.headers["content-type"]
    reader_all = list(csv.reader(io.StringIO(res_all.text)))
    assert reader_all[0] == ["customer_id", "eligible", "score", "p_treated", "p_control", "rank", "selected", "reason"]
    # 1 header + 5 customers
    assert len(reader_all) == 6
    # Verify boolean strings are lowercase true/false
    for row in reader_all[1:]:
        assert row[1] in ("true", "false")
        assert row[6] in ("true", "false")

    # Export scope=selected
    res_sel = client.get(f"/api/v1/allocations/{alloc_id}/export?scope=selected")
    assert res_sel.status_code == 200
    reader_sel = list(csv.reader(io.StringIO(res_sel.text)))
    assert reader_sel[0] == ["rank", "customer_id", "score"]
    # 1 header + 2 selected customers
    assert len(reader_sel) == 3
    assert reader_sel[1][0] == "1"
    assert reader_sel[2][0] == "2"

    # Invalid scope -> 400 INVALID_REQUEST_PARAM
    res_bad = client.get(f"/api/v1/allocations/{alloc_id}/export?scope=invalid")
    assert res_bad.status_code == 400
    assert res_bad.json()["error"]["code"] == "INVALID_REQUEST_PARAM"


def test_list_and_get_allocations(client: TestClient):
    campaign_id, batch_id = setup_campaign_and_batch(client, num_customers=4, eligible_count=4)

    create_res = client.post("/api/v1/allocations", json={
        "campaign_id": campaign_id,
        "batch_id": batch_id,
        "method": "random",
        "budget": {"k": 2, "k_pct": None},
    })
    alloc_id = create_res.json()["allocation_id"]

    # Filter by campaign
    camp_filter = client.get(f"/api/v1/allocations?campaign_id={campaign_id}")
    assert camp_filter.status_code == 200
    assert any(a["allocation_id"] == alloc_id for a in camp_filter.json()["items"])

    # Filter by batch
    batch_filter = client.get(f"/api/v1/allocations?batch_id={batch_id}")
    assert batch_filter.status_code == 200
    assert any(a["allocation_id"] == alloc_id for a in batch_filter.json()["items"])

    # Get details
    get_res = client.get(f"/api/v1/allocations/{alloc_id}")
    assert get_res.status_code == 200
    assert get_res.json()["allocation_id"] == alloc_id
    assert "stats" in get_res.json()
    assert "selected_customers" in get_res.json()
    assert "all_customers" in get_res.json()

    # 404
    not_found = client.get("/api/v1/allocations/alc_nonexistent")
    assert not_found.status_code == 404
    assert not_found.json()["error"]["code"] == "NOT_FOUND"
