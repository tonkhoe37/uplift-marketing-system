import json
import urllib.request
import urllib.error

BASE_URL = "http://127.0.0.1:8080/api/v1"

def req(method: str, path: str, body: dict | None = None) -> tuple[int, dict | str]:
    url = f"{BASE_URL}{path}"
    data = json.dumps(body).encode("utf-8") if body is not None else None
    headers = {"Content-Type": "application/json"} if body is not None else {}
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(req, timeout=10) as resp:
            content_type = resp.headers.get("Content-Type", "")
            raw = resp.read().decode("utf-8")
            if "application/json" in content_type:
                return resp.status, json.loads(raw)
            return resp.status, raw
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8")
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, raw

def main():
    print("--- 1. Checking /health ---")
    status, health = req("GET", "/health")
    assert status == 200, f"Health status {status}: {health}"
    assert health["status"] == "ok"
    assert health["database"] == "ok"
    assert health["model_service"] == {"reachable": True, "ready": True}
    print("Health OK:", health)

    print("\n--- 2. Checking /config ---")
    status, config = req("GET", "/config")
    assert status == 200, f"Config status {status}: {config}"
    assert config["model_ready"] is True
    assert config["mock_model"] is False
    assert config["model_version"] == "criteo-s-lr-20261125"
    assert config["feature_schema_version"] == "criteo-v1"
    assert config["treatment"]["treatment_id"] == "T1"
    features = [f["name"] for f in config["features"]]
    assert len(features) == 12
    print("Config OK: model_version =", config["model_version"], "features =", features)

    print("\n--- 3. Checking /evaluation ---")
    status, eval_data = req("GET", "/evaluation")
    assert status == 200, f"Evaluation status {status}: {eval_data}"
    assert eval_data["evaluation_status"] == "completed"
    assert eval_data["mock"] is False
    assert eval_data["model_version"] == "criteo-s-lr-20261125"
    print("Evaluation OK: status =", eval_data["evaluation_status"], "results count =", len(eval_data["results"]))

    print("\n--- 4. Creating Candidate Batch with Criteo features ---")
    # Sample features from demo_candidates.csv
    c1_feats = {"f0": 17.97775, "f1": 10.059654, "f2": 8.886019, "f3": 2.039645, "f4": 10.280525, "f5": 4.1154532, "f6": -5.9876666, "f7": 4.8338146, "f8": 3.9107919, "f9": 13.190056, "f10": 5.300375, "f11": -0.16867922}
    c2_feats = {"f0": 23.33614, "f1": 10.059654, "f2": 8.214383, "f3": 4.6798816, "f4": 10.280525, "f5": 4.1154532, "f6": -4.5954595, "f7": 4.8338146, "f8": 3.971858, "f9": 13.190056, "f10": 5.300375, "f11": -0.16867922}
    c3_feats = {"f0": 16.796415, "f1": 10.059654, "f2": 8.214383, "f3": 3.3597631, "f4": 10.280525, "f5": 4.1154532, "f6": -2.4111147, "f7": 4.8338146, "f8": 3.971858, "f9": 13.190056, "f10": 5.300375, "f11": -0.16867922}
    c4_feats = {"f0": 12.6163645, "f1": 10.059654, "f2": 8.222476, "f3": 4.6798816, "f4": 11.973288, "f5": 4.1154532, "f6": 0.2944427, "f7": 4.8338146, "f8": 3.7459366, "f9": 49.432182, "f10": 5.601574, "f11": -0.26735023}
    c5_feats = {"f0": 13.9541445, "f1": 10.059654, "f2": 8.214383, "f3": 1.8153237, "f4": 10.280525, "f5": 4.1154532, "f6": -5.5764136, "f7": 4.8338146, "f8": 3.971858, "f9": 13.190056, "f10": 5.300375, "f11": -0.16867922}

    batch_payload = {
        "name": "Real Model Smoke Batch",
        "expected_feature_schema_version": "criteo-v1",
        "customers": [
            {"customer_id": "SMOKE_KH001", "eligible": True, "features": c1_feats},
            {"customer_id": "SMOKE_KH002", "eligible": True, "features": c2_feats},
            {"customer_id": "SMOKE_KH003", "eligible": True, "features": c3_feats},
            {"customer_id": "SMOKE_KH004", "eligible": True, "features": c4_feats},
            {"customer_id": "SMOKE_KH005", "eligible": False, "features": c5_feats},
        ]
    }
    status, batch = req("POST", "/candidate-batches", batch_payload)
    assert status == 201, f"Batch creation failed: {batch}"
    batch_id = batch["batch_id"]
    assert batch["total_customers"] == 5
    assert batch["eligible_customers"] == 4
    assert batch["feature_schema_version"] == "criteo-v1"
    print(f"Batch created OK: batch_id={batch_id}")

    print("\n--- 5. Creating Campaign ---")
    campaign_payload = {
        "name": "Real Model Smoke Campaign",
        "treatment_id": "T1",
        "budget": {"k": 2, "k_pct": None}
    }
    status, campaign = req("POST", "/campaigns", campaign_payload)
    assert status == 201, f"Campaign creation failed: {campaign}"
    campaign_id = campaign["campaign_id"]
    print(f"Campaign created OK: campaign_id={campaign_id}")

    print("\n--- 6. Creating Allocation (uplift / default) ---")
    alloc_payload = {
        "campaign_id": campaign_id,
        "batch_id": batch_id,
        "method": "uplift",
        "variant": "default",
        "seed": 42
    }
    status, alloc = req("POST", "/allocations", alloc_payload)
    assert status == 201, f"Allocation creation failed: {alloc}"
    alloc_id = alloc["allocation_id"]
    assert alloc["status"] == "draft"
    assert alloc["mock_model"] is False
    assert alloc["model_version"] == "criteo-s-lr-20261125"
    assert alloc["feature_schema_version"] == "criteo-v1"
    assert alloc["variant"] == "s_learner"
    assert alloc["k_effective"] == 2
    assert alloc["total_customers"] == 5
    assert alloc["eligible_customers"] == 4
    print(f"Allocation created OK: alloc_id={alloc_id}, selected_count={alloc['selected_count']}, variant={alloc['variant']}")
    print("Selected customers:", alloc["selected_customers"])
    for r in alloc["all_customers"]:
        if r["customer_id"] == "SMOKE_KH005":
            assert r["eligible"] is False
            assert r["score"] is None
            assert r["rank"] is None
            assert r["selected"] is False
            assert r["reason"] == "not_eligible"
        else:
            assert r["eligible"] is True
            assert r["score"] is not None
            assert r["p_treated"] is not None
            assert r["p_control"] is not None

    print("\n--- 7. Approving Allocation ---")
    status, approved = req("POST", f"/allocations/{alloc_id}/approve")
    assert status == 200, f"Approve failed: {approved}"
    assert approved["status"] == "approved"
    approved_at_first = approved["approved_at"]
    assert approved_at_first is not None
    # Repeat approval check (idempotence)
    status, approved_again = req("POST", f"/allocations/{alloc_id}/approve")
    assert status == 200
    assert approved_again["approved_at"] == approved_at_first
    print(f"Approval OK: approved_at={approved_at_first} (idempotent verified)")

    print("\n--- 8. Exporting CSV ---")
    status, csv_all = req("GET", f"/allocations/{alloc_id}/export?scope=all")
    assert status == 200, f"CSV export all failed: {csv_all}"
    lines_all = csv_all.strip().split("\r\n")
    assert lines_all[0] == "customer_id,eligible,score,p_treated,p_control,rank,selected,reason"
    assert len(lines_all) == 6  # header + 5 customers
    print("CSV scope=all lines count:", len(lines_all))
    print("CSV scope=all sample row:", lines_all[1])

    status, csv_sel = req("GET", f"/allocations/{alloc_id}/export?scope=selected")
    assert status == 200, f"CSV export selected failed: {csv_sel}"
    lines_sel = csv_sel.strip().split("\r\n")
    assert lines_sel[0] == "rank,customer_id,score"
    assert len(lines_sel) == alloc["selected_count"] + 1
    print("CSV scope=selected lines count:", len(lines_sel))
    if len(lines_sel) > 1:
        print("CSV scope=selected top row:", lines_sel[1])

    print("\n--- 9. Verifying other methods (response, random, t_learner) ---")
    for m, v in [("response", None), ("random", None), ("uplift", "t_learner")]:
        status, alt_alloc = req("POST", "/allocations", {
            "campaign_id": campaign_id,
            "batch_id": batch_id,
            "method": m,
            "variant": v,
            "seed": 42
        })
        assert status == 201, f"{m} ({v}) failed: {alt_alloc}"
        print(f"Method {m} (variant={alt_alloc['variant']}) OK: alloc_id={alt_alloc['allocation_id']}, selected={alt_alloc['selected_count']}")

    print("\n==========================================")
    print("ALL SMOKE INTEGRATION CHECKS PASSED!")
    print(f"Batch ID: {batch_id}")
    print(f"Campaign ID: {campaign_id}")
    print(f"Allocation ID: {alloc_id}")
    print("==========================================")

if __name__ == "__main__":
    main()
