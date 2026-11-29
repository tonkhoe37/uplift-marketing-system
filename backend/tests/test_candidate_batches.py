from fastapi.testclient import TestClient


def make_valid_customer(cid: str, eligible: bool = True, f3_null: bool = False):
    features = {f"f{i}": float(i) * 0.1 for i in range(12)}
    if f3_null:
        features["f3"] = None
    return {
        "customer_id": cid,
        "eligible": eligible,
        "features": features,
    }


def test_create_candidate_batch_success(client: TestClient):
    customers = [
        make_valid_customer("C001", eligible=True),
        make_valid_customer("C002", eligible=False),
        make_valid_customer("C003", eligible=True, f3_null=True),
    ]
    payload = {
        "name": "Test Batch 1",
        "expected_feature_schema_version": "MOCK-fs-1",
        "customers": customers,
    }
    response = client.post("/api/v1/candidate-batches", json=payload)
    assert response.status_code == 201
    data = response.json()
    assert data["name"] == "Test Batch 1"
    assert data["total_customers"] == 3
    assert data["eligible_customers"] == 2
    assert data["feature_schema_version"] == "MOCK-fs-1"
    assert data["batch_id"].startswith("bat_")


def test_create_candidate_batch_oversized_rejected(client: TestClient):
    customers = [make_valid_customer(f"C_{i}") for i in range(5001)]
    payload = {"name": "Too big", "customers": customers}
    response = client.post("/api/v1/candidate-batches", json=payload)
    assert response.status_code == 413
    assert response.json()["error"]["code"] == "BATCH_TOO_LARGE"


def test_create_candidate_batch_empty_rejected(client: TestClient):
    payload = {"name": "Empty", "customers": []}
    response = client.post("/api/v1/candidate-batches", json=payload)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "EMPTY_CUSTOMERS"


def test_create_candidate_batch_duplicate_id_rejected(client: TestClient):
    customers = [
        make_valid_customer("DUP01"),
        make_valid_customer("DUP01"),
    ]
    payload = {"name": "Dup batch", "customers": customers}
    response = client.post("/api/v1/candidate-batches", json=payload)
    assert response.status_code == 422
    err = response.json()["error"]
    assert err["code"] == "DUPLICATE_CUSTOMER_ID"
    assert err["details"]["customer_id"] == "DUP01"


def test_create_candidate_batch_missing_required_feature(client: TestClient):
    cust = make_valid_customer("C001")
    del cust["features"]["f1"]
    payload = {"name": "Missing feature", "customers": [cust]}
    response = client.post("/api/v1/candidate-batches", json=payload)
    assert response.status_code == 422
    err = response.json()["error"]
    assert err["code"] == "INVALID_FEATURE_SCHEMA"
    assert err["details"]["field"] == "f1"


def test_create_candidate_batch_rejects_numeric_string_feature(client: TestClient):
    cust = make_valid_customer("C001")
    cust["features"]["f1"] = "1.234"
    payload = {"name": "String feature", "customers": [cust]}
    response = client.post("/api/v1/candidate-batches", json=payload)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "INVALID_FEATURE_SCHEMA"


def test_create_candidate_batch_rejects_boolean_feature(client: TestClient):
    cust = make_valid_customer("C001")
    cust["features"]["f1"] = True
    payload = {"name": "Boolean feature", "customers": [cust]}
    response = client.post("/api/v1/candidate-batches", json=payload)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "INVALID_FEATURE_SCHEMA"


def test_create_candidate_batch_rejects_non_boolean_eligible(client: TestClient):
    cust = make_valid_customer("C001")
    cust["eligible"] = "true"
    payload = {"name": "String eligible", "customers": [cust]}
    response = client.post("/api/v1/candidate-batches", json=payload)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "INVALID_REQUEST_BODY"


def test_create_candidate_batch_schema_mismatch(client: TestClient):
    payload = {
        "name": "Mismatch version",
        "expected_feature_schema_version": "OLD-VERSION-0",
        "customers": [make_valid_customer("C001")],
    }
    response = client.post("/api/v1/candidate-batches", json=payload)
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "INVALID_FEATURE_SCHEMA"


def test_create_candidate_batch_unsupported_media_type(client: TestClient):
    response = client.post(
        "/api/v1/candidate-batches",
        content="plain text",
        headers={"Content-Type": "text/plain"},
    )
    assert response.status_code == 415
    assert response.json()["error"]["code"] == "UNSUPPORTED_MEDIA_TYPE"


def test_create_candidate_batch_malformed_json(client: TestClient):
    response = client.post(
        "/api/v1/candidate-batches",
        content="{broken json",
        headers={"Content-Type": "application/json"},
    )
    assert response.status_code == 422
    assert response.json()["error"]["code"] == "INVALID_REQUEST_BODY"


def test_list_and_get_candidate_batches(client: TestClient):
    payload = {
        "name": "Listable Batch",
        "customers": [make_valid_customer("L001")],
    }
    create_res = client.post("/api/v1/candidate-batches", json=payload)
    assert create_res.status_code == 201
    batch_id = create_res.json()["batch_id"]

    list_res = client.get("/api/v1/candidate-batches")
    assert list_res.status_code == 200
    items = list_res.json()["items"]
    assert any(b["batch_id"] == batch_id for b in items)

    get_res = client.get(f"/api/v1/candidate-batches/{batch_id}")
    assert get_res.status_code == 200
    assert get_res.json()["batch_id"] == batch_id
    assert "features" not in get_res.json()

    not_found = client.get("/api/v1/candidate-batches/bat_nonexistent")
    assert not_found.status_code == 404
    assert not_found.json()["error"]["code"] == "NOT_FOUND"
