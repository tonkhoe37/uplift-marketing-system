import numpy as np

from conftest import FEATURES
from uplift.data import xty
from uplift.models import random_priority


def feats(v=0.5):
    return {f: v for f in FEATURES}


def post(client, body, ctype="application/json"):
    import json
    data = body if isinstance(body, (bytes, str)) else json.dumps(body)
    return client.post("/v1/predict", content=data, headers={"Content-Type": ctype})


def code(r):
    return r.json()["error"]["code"]


def test_health_info(client):
    assert client.get("/health").json()["ready"] is True
    info = client.get("/v1/info").json()
    assert {m["method"] for m in info["methods"]} == {"random", "response", "uplift"}
    assert [f["name"] for f in info["features"]] == FEATURES
    assert info["max_batch_size"] == 1000


def test_predict_dung_thu_tu_va_variant(client):
    ids = ["c1", "C1", "0123", " x "]
    r = post(client, {"method": "uplift", "variant": None, "customers": [{"customer_id": i, "features": feats()}
                                                                          for i in ids]})
    j = r.json()
    assert r.status_code == 200
    assert [s["customer_id"] for s in j["scores"]] == ids
    assert j["variant"] == "t_learner" and j["score_type"] == "uplift_probability_delta"
    for s in j["scores"]:
        assert abs(s["score"] - (s["p_treated"] - s["p_control"])) < 1e-9


def test_random_dung_cong_thuc(client):
    r = post(client, {"method": "random", "seed": 42, "customers": [{"customer_id": "C001", "features": feats()}]})
    assert r.json()["scores"][0]["score"] == random_priority(42, "C001")


def test_api_trung_diem_offline(client, small_data, trained):
    part = small_data.head(100)
    X, _, _ = xty(part, FEATURES)
    offline = trained["s_learner"].predict(X)[0]
    customers = [{"customer_id": f"R{i}", "features": {f: float(part.iloc[i][f]) for f in FEATURES}}
                 for i in range(len(part))]
    r = post(client, {"method": "uplift", "variant": "s_learner", "customers": customers})
    api = np.array([s["score"] for s in r.json()["scores"]])
    assert np.max(np.abs(api - offline)) < 1e-9


def test_loi_chuan(client):
    ok = [{"customer_id": "A", "features": feats()}]
    assert code(post(client, {"method": "x", "customers": ok})) == "INVALID_METHOD"
    assert code(post(client, {"method": "random", "variant": "t_learner", "customers": ok})) == "INVALID_VARIANT"
    assert code(post(client, {"method": "uplift", "customers": [], })) == "EMPTY_CUSTOMERS"
    miss = feats()
    miss.pop("f0")
    assert code(post(client, {"method": "uplift", "customers": [{"customer_id": "A", "features": miss}]})) \
        == "INVALID_FEATURE_SCHEMA"
    bad = feats()
    bad["f1"] = "1.5"
    assert code(post(client, {"method": "uplift", "customers": [{"customer_id": "A", "features": bad}]})) \
        == "INVALID_FEATURE_SCHEMA"
    bad["f1"] = True
    assert post(client, {"method": "uplift", "customers": [{"customer_id": "A", "features": bad}]}).status_code == 422
    assert code(post(client, {"method": "uplift", "customers": ok * 2})) == "DUPLICATE_CUSTOMER_ID"
    big = [{"customer_id": str(i), "features": feats()} for i in range(1001)]
    assert post(client, {"method": "uplift", "customers": big}).status_code == 413
    assert code(post(client, {"method": "uplift", "expected_feature_schema_version": "khac",
                              "customers": ok})) == "INVALID_FEATURE_SCHEMA"
    assert code(post(client, b"{oops")) == "INVALID_REQUEST_BODY"
    assert code(post(client, '{"method":"uplift","customers":[{"customer_id":"A","features":{"f0":NaN}}]}')) \
        == "INVALID_REQUEST_BODY"
    assert post(client, {"method": "uplift", "customers": ok}, ctype="text/plain").status_code == 415
    assert code(post(client, {"method": "uplift", "seed": "1", "customers": ok})) == "INVALID_REQUEST_BODY"
    assert code(client.get("/v1/predict")) == "METHOD_NOT_ALLOWED"
    assert code(client.get("/khong-co")) == "ROUTE_NOT_FOUND"


def test_null_hop_le(client):
    r = post(client, {"method": "uplift", "customers": [{"customer_id": "A", "features": {f: None for f in FEATURES}}]})
    assert r.status_code == 200


def test_evaluation_pending_khi_chua_co_report(client):
    j = client.get("/v1/evaluation").json()
    assert j["evaluation_status"] == "pending" and j["results"] == [] and j["conclusion"]["level"] == "none"
