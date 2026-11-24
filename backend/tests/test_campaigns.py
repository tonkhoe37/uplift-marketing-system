from fastapi.testclient import TestClient


def test_create_campaign_absolute_budget_success(client: TestClient):
    payload = {
        "name": "Campaign Absolute",
        "description": "Test description",
        "treatment_id": "T_MOCK",
        "budget": {"k": 100, "k_pct": None},
    }
    response = client.post("/api/v1/campaigns", json=payload)
    assert response.status_code == 201
    data = response.json()
    assert data["name"] == "Campaign Absolute"
    assert data["treatment_id"] == "T_MOCK"
    assert data["budget"] == {"k": 100, "k_pct": None}
    assert data["campaign_id"].startswith("cmp_")


def test_create_campaign_pct_budget_success(client: TestClient):
    payload = {
        "name": "Campaign Pct",
        "treatment_id": "T_MOCK",
        "budget": {"k": None, "k_pct": 25.5},
    }
    response = client.post("/api/v1/campaigns", json=payload)
    assert response.status_code == 201
    assert response.json()["budget"] == {"k": None, "k_pct": 25.5}


def test_create_campaign_invalid_treatment(client: TestClient):
    payload = {
        "name": "Bad Treatment",
        "treatment_id": "UNKNOWN_TREATMENT",
        "budget": {"k": 10, "k_pct": None},
    }
    response = client.post("/api/v1/campaigns", json=payload)
    assert response.status_code == 400
    err = response.json()["error"]
    assert err["code"] == "INVALID_TREATMENT"
    assert err["details"]["treatment_id"] == "UNKNOWN_TREATMENT"


def test_create_campaign_invalid_budget_both_or_neither(client: TestClient):
    # Both set
    payload_both = {
        "name": "Both budget",
        "treatment_id": "T_MOCK",
        "budget": {"k": 100, "k_pct": 20.0},
    }
    res_both = client.post("/api/v1/campaigns", json=payload_both)
    assert res_both.status_code == 400
    assert res_both.json()["error"]["code"] == "INVALID_BUDGET"

    # Neither set
    payload_none = {
        "name": "None budget",
        "treatment_id": "T_MOCK",
        "budget": {"k": None, "k_pct": None},
    }
    res_none = client.post("/api/v1/campaigns", json=payload_none)
    assert res_none.status_code == 400
    assert res_none.json()["error"]["code"] == "INVALID_BUDGET"


def test_create_campaign_invalid_budget_bounds(client: TestClient):
    for bad_k in [0, 5001, -1]:
        payload = {"name": "Bad k", "treatment_id": "T_MOCK", "budget": {"k": bad_k, "k_pct": None}}
        res = client.post("/api/v1/campaigns", json=payload)
        assert res.status_code == 400
        assert res.json()["error"]["code"] == "INVALID_BUDGET"

    for bad_pct in [0, 0.0, 100.1, -1.0]:
        payload = {"name": "Bad pct", "treatment_id": "T_MOCK", "budget": {"k": None, "k_pct": bad_pct}}
        res = client.post("/api/v1/campaigns", json=payload)
        assert res.status_code == 400
        assert res.json()["error"]["code"] == "INVALID_BUDGET"


def test_create_campaign_invalid_budget_types(client: TestClient):
    for bad_k in ["100", True, False, 10.5]:
        payload = {"name": "Bad type k", "treatment_id": "T_MOCK", "budget": {"k": bad_k, "k_pct": None}}
        res = client.post("/api/v1/campaigns", json=payload)
        assert res.status_code == 400
        assert res.json()["error"]["code"] == "INVALID_BUDGET"

    for bad_pct in ["20", True, False]:
        payload = {"name": "Bad type pct", "treatment_id": "T_MOCK", "budget": {"k": None, "k_pct": bad_pct}}
        res = client.post("/api/v1/campaigns", json=payload)
        assert res.status_code == 400
        assert res.json()["error"]["code"] == "INVALID_BUDGET"


def test_list_and_get_campaigns(client: TestClient):
    payload = {
        "name": "Listing Campaign",
        "treatment_id": "T_MOCK",
        "budget": {"k": 50, "k_pct": None},
    }
    create_res = client.post("/api/v1/campaigns", json=payload)
    assert create_res.status_code == 201
    cid = create_res.json()["campaign_id"]

    list_res = client.get("/api/v1/campaigns")
    assert list_res.status_code == 200
    items = list_res.json()["items"]
    assert any(c["campaign_id"] == cid for c in items)

    get_res = client.get(f"/api/v1/campaigns/{cid}")
    assert get_res.status_code == 200
    assert get_res.json()["campaign_id"] == cid

    not_found = client.get("/api/v1/campaigns/cmp_nonexistent")
    assert not_found.status_code == 404
    assert not_found.json()["error"]["code"] == "NOT_FOUND"
