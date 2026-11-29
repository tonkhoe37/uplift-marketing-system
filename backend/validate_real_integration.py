"""Kiểm tra nhanh Backend + Model THẬT (X5) sau khi docker compose up.

    python backend/validate_real_integration.py

Cần: model_service/artifacts/ đã có mô hình X5 (chạy pipeline trong model_service/README.md).
Dùng 5 khách đầu tiên trong model_service/artifacts/demo_candidates.csv.
"""
import csv
import json
import os
import urllib.request
import urllib.error
from pathlib import Path

BASE_URL = os.environ.get("BACKEND_URL", "http://127.0.0.1:8082") + "/api/v1"   # cổng trên máy theo docker-compose.yml
SCHEMA = "x5-v1"
DEMO_CSV = Path(__file__).resolve().parents[1] / "model_service" / "artifacts" / "demo_candidates.csv"


def demo_customers(features: list[str], n: int = 5) -> list[dict]:
    with open(DEMO_CSV, encoding="utf-8") as f:
        rows = [r for _, r in zip(range(n), csv.DictReader(f))]
    return [{"customer_id": f"SMOKE_{r['customer_id']}", "eligible": i < n - 1,
             "features": {k: (float(r[k]) if r[k] != "" else None) for k in features}}
            for i, r in enumerate(rows)]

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
    assert config["model_version"].startswith("x5-")
    assert config["feature_schema_version"] == SCHEMA
    assert config["treatment"]["treatment_id"] == "T1"
    features = [f["name"] for f in config["features"]]
    assert len(features) == 19
    model_version = config["model_version"]
    default_variant = next(m["default_variant"] for m in config["methods"] if m["method"] == "uplift")
    print("Config OK: model_version =", config["model_version"], "features =", features)

    print("\n--- 3. Checking /evaluation ---")
    status, eval_data = req("GET", "/evaluation")
    assert status == 200, f"Evaluation status {status}: {eval_data}"
    assert eval_data["evaluation_status"] == "completed"
    assert eval_data["mock"] is False
    assert eval_data["model_version"] == model_version
    print("Evaluation OK: status =", eval_data["evaluation_status"], "results count =", len(eval_data["results"]))

    print("\n--- 4. Creating Candidate Batch with X5 features (demo_candidates.csv) ---")
    batch_payload = {
        "name": "Real Model Smoke Batch",
        "expected_feature_schema_version": SCHEMA,
        "customers": demo_customers(features),
    }
    ineligible_id = batch_payload["customers"][-1]["customer_id"]   # khách cuối có eligible = false
    status, batch = req("POST", "/candidate-batches", batch_payload)
    assert status == 201, f"Batch creation failed: {batch}"
    batch_id = batch["batch_id"]
    assert batch["total_customers"] == 5
    assert batch["eligible_customers"] == 4
    assert batch["feature_schema_version"] == SCHEMA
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
    assert alloc["model_version"] == model_version
    assert alloc["feature_schema_version"] == SCHEMA
    assert alloc["variant"] == default_variant
    assert alloc["k_effective"] == 2
    assert alloc["total_customers"] == 5
    assert alloc["eligible_customers"] == 4
    print(f"Allocation created OK: alloc_id={alloc_id}, selected_count={alloc['selected_count']}, variant={alloc['variant']}")
    print("Selected customers:", alloc["selected_customers"])
    for r in alloc["all_customers"]:
        if r["customer_id"] == ineligible_id:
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
