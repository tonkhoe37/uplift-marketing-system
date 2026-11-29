from fastapi.testclient import TestClient
from conftest import make_valid_customer


def test_batch_and_allocation_100_customers(client: TestClient):
    customers = [make_valid_customer(f"C100_{i:04d}", eligible=True) for i in range(100)]
    batch_res = client.post("/api/v1/candidate-batches", json={"name": "Scale 100", "customers": customers})
    assert batch_res.status_code == 201
    batch_id = batch_res.json()["batch_id"]

    camp_res = client.post("/api/v1/campaigns", json={
        "name": "Camp 100",
        "treatment_id": "T_MOCK",
        "budget": {"k": 20, "k_pct": None},
    })
    assert camp_res.status_code == 201
    campaign_id = camp_res.json()["campaign_id"]

    alloc_res = client.post("/api/v1/allocations", json={
        "campaign_id": campaign_id,
        "batch_id": batch_id,
        "method": "uplift",
        "budget": {"k": 20, "k_pct": None},
    })
    assert alloc_res.status_code == 201
    data = alloc_res.json()
    assert data["total_customers"] == 100
    assert data["eligible_customers"] == 100
    assert data["k_effective"] == 20
    assert len(data["all_customers"]) == 100


def test_batch_and_allocation_1000_customers(client: TestClient):
    customers = [make_valid_customer(f"C1K_{i:04d}", eligible=True) for i in range(1000)]
    batch_res = client.post("/api/v1/candidate-batches", json={"name": "Scale 1000", "customers": customers})
    assert batch_res.status_code == 201
    batch_id = batch_res.json()["batch_id"]

    camp_res = client.post("/api/v1/campaigns", json={
        "name": "Camp 1000",
        "treatment_id": "T_MOCK",
        "budget": {"k": 200, "k_pct": None},
    })
    assert camp_res.status_code == 201
    campaign_id = camp_res.json()["campaign_id"]

    alloc_res = client.post("/api/v1/allocations", json={
        "campaign_id": campaign_id,
        "batch_id": batch_id,
        "method": "response",
        "budget": {"k": 200, "k_pct": None},
    })
    assert alloc_res.status_code == 201
    data = alloc_res.json()
    assert data["total_customers"] == 1000
    assert data["eligible_customers"] == 1000
    assert data["selected_count"] == 200
    assert len(data["selected_customers"]) == 200
    assert len(data["all_customers"]) == 1000


def test_batch_and_allocation_5000_customers(client: TestClient):
    # Maximum allowed batch size: 5000 customers
    customers = [make_valid_customer(f"C5K_{i:05d}", eligible=True) for i in range(5000)]
    batch_res = client.post("/api/v1/candidate-batches", json={"name": "Scale 5000", "customers": customers})
    assert batch_res.status_code == 201
    batch_id = batch_res.json()["batch_id"]

    camp_res = client.post("/api/v1/campaigns", json={
        "name": "Camp 5000",
        "treatment_id": "T_MOCK",
        "budget": {"k": 500, "k_pct": None},
    })
    assert camp_res.status_code == 201
    campaign_id = camp_res.json()["campaign_id"]

    alloc_res = client.post("/api/v1/allocations", json={
        "campaign_id": campaign_id,
        "batch_id": batch_id,
        "method": "random",
        "budget": {"k": 500, "k_pct": None},
    })
    assert alloc_res.status_code == 201
    data = alloc_res.json()
    assert data["total_customers"] == 5000
    assert data["eligible_customers"] == 5000
    assert data["selected_count"] == 500
    assert len(data["selected_customers"]) == 500
    assert len(data["all_customers"]) == 5000
