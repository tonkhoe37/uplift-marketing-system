#!/usr/bin/env python3
"""Kiểm tra Model Service có đúng hợp đồng API (contracts/openapi-model.yaml) không.

    pip install -r tools/requirements.txt
    python tools/check_model_contract.py --url http://localhost:8001

- Validate mọi response 2xx/4xx theo JSON Schema trong contracts/openapi-*.yaml.
- Kiểm tra quy tắc nghiệp vụ: thứ tự score, Top-K, reason, k_effective, random tái lập, lỗi chuẩn...
- Script CHỈ kiểm tra hợp đồng; KHÔNG chứng minh model có chất lượng nhân quả.
Exit code 0 = tất cả PASS.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import io
import json
import math
import random
import sys
import urllib.error
import urllib.request
from pathlib import Path

try:
    import yaml
    from jsonschema import Draft202012Validator
    from referencing import Registry, Resource
    from referencing.jsonschema import DRAFT202012
except ImportError:
    sys.exit("Thiếu thư viện. Chạy: pip install -r tools/requirements.txt")

ROOT = Path(__file__).resolve().parent.parent
CONTRACTS = ROOT / "contracts"
MODEL_URI = "urn:contract:openapi-model.yaml"

# ----------------------------------------------------------------- schema registry
_model_doc = yaml.safe_load((CONTRACTS / "openapi-model.yaml").read_text(encoding="utf-8"))
_REG = Registry().with_resources([
    (MODEL_URI, Resource.from_contents(_model_doc, default_specification=DRAFT202012)),
])


def schema_errors(doc_uri: str, name: str, instance) -> list[str]:
    v = Draft202012Validator({"$ref": f"{doc_uri}#/components/schemas/{name}"}, registry=_REG)
    return [f"{'/'.join(map(str, e.absolute_path)) or '<root>'}: {e.message}"[:300] for e in v.iter_errors(instance)]


# ----------------------------------------------------------------- reporting
class Report:
    def __init__(self):
        self.passed = self.failed = self.warned = 0

    def ok(self, cond: bool, name: str, detail: str = ""):
        if cond:
            self.passed += 1
            print(f"  \033[32mPASS\033[0m {name}")
        else:
            self.failed += 1
            print(f"  \033[31mFAIL\033[0m {name}" + (f"\n       -> {detail}" if detail else ""))
        return cond

    def warn(self, name: str, detail: str = ""):
        self.warned += 1
        print(f"  \033[33mWARN\033[0m {name}" + (f" -> {detail}" if detail else ""))

    def section(self, title: str):
        print(f"\n== {title}")

    def schema(self, doc_uri, name, inst, label):
        errs = schema_errors(doc_uri, name, inst)
        return self.ok(not errs, f"{label}: đúng schema {name}", "; ".join(errs[:5]))

    def finish(self) -> int:
        print(f"\nKẾT QUẢ: {self.passed} PASS, {self.failed} FAIL, {self.warned} WARN")
        return 0 if self.failed == 0 else 1


# ----------------------------------------------------------------- HTTP
class Resp:
    def __init__(self, status, headers, raw: bytes):
        self.status, self.headers, self.raw = status, headers, raw

    @property
    def text(self):
        return self.raw.decode("utf-8", errors="replace")

    @property
    def json(self):
        try:
            return json.loads(self.text)
        except Exception:  # noqa: BLE001
            return None


def http(base, method, path, body=None, raw: bytes | None = None, ctype="application/json", headers=None, timeout=60):
    data = raw if raw is not None else (None if body is None else json.dumps(body).encode("utf-8"))
    h = {"Content-Type": ctype} if data is not None else {}
    h.update(headers or {})
    req = urllib.request.Request(base.rstrip("/") + path, data=data, method=method, headers=h)
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return Resp(r.status, r.headers, r.read())
    except urllib.error.HTTPError as e:
        return Resp(e.code, e.headers, e.read())
    except Exception as e:  # noqa: BLE001
        sys.exit(f"Không kết nối được {base}{path}: {e}")


def expect_error(rep: Report, r: Resp, status: int, codes, label: str):
    codes = [codes] if isinstance(codes, str) else codes
    j = r.json
    errs = schema_errors(MODEL_URI, "ApiError", j) if j is not None else ["body không phải JSON"]
    code = (j or {}).get("error", {}).get("code") if isinstance(j, dict) else None
    rep.ok(r.status == status and not errs and code in codes,
           f"{label} -> {status} {'/'.join(codes)}",
           f"nhận HTTP {r.status}, code={code}, schema_errors={errs[:2]}, body={r.text[:200]}")


# ----------------------------------------------------------------- shared rules
def random_priority(seed: int, cid: str) -> float:
    return int(hashlib.sha256(f"{seed}:{cid}".encode("utf-8")).hexdigest()[:13], 16) / float(16 ** 13)


def make_customers(features: list[dict], n: int, prefix="C", seed=1, n_ineligible=0, with_eligible=False):
    rnd = random.Random(seed)
    out = []
    for i in range(n):
        f = {}
        for spec in features:
            if spec["required"] or rnd.random() < 0.7:
                f[spec["name"]] = None if rnd.random() < 0.05 else round(rnd.uniform(-2, 2), 4)
        f["__extra_key_should_be_ignored"] = 123.0
        c = {"customer_id": f"{prefix}{i + 1:04d}", "features": f}
        if with_eligible:
            c["eligible"] = i >= n_ineligible
        out.append(c)
    if with_eligible:
        rnd.shuffle(out)  # ineligible nằm rải rác
    return out


def check_evaluation(rep: Report, ev: dict, doc_uri: str, label: str):
    if not rep.schema(doc_uri if doc_uri == MODEL_URI else MODEL_URI, "EvaluationReport", ev, label):
        return
    st = ev["evaluation_status"]
    rep.ok(True, f"{label}: evaluation_status={st}, mock={ev['mock']}")
    if ev["mock"] is False and "SYNTHETIC" in (ev.get("dataset") or {}).get("name", "").upper():
        rep.ok(False, f"{label}: mock=false nhưng dataset là SYNTHETIC")
    if st == "pending":
        rep.ok(not ev["results"] and not ev["auuc"] and not ev["qini_curves"],
               f"{label}: pending => results/auuc/qini_curves rỗng")
        rep.ok(ev["conclusion"]["level"] == "none", f"{label}: pending => conclusion.level=none")
        return
    if st == "failed":
        rep.ok(bool(ev["error_message"]), f"{label}: failed => error_message khác null")
        return
    # completed
    n = ev["n_evaluated"]
    grid = ev["k_grid_pct"]
    rep.ok(isinstance(n, int) and n > 0, f"{label}: completed => n_evaluated > 0")
    rep.ok(bool(grid), f"{label}: completed => k_grid_pct không rỗng")
    rep.ok(ev["k_primary_pct"] in grid, f"{label}: k_primary_pct thuộc k_grid_pct")
    rep.ok(ev["evaluation_split"] in ("validation", "test"), f"{label}: evaluation_split đã xác định")
    if ev["evaluation_split"] == "test":
        rep.ok(ev["model_frozen_before_test"] and ev["test_evaluated"],
               f"{label}: split=test => model_frozen_before_test & test_evaluated = true")
    if not ev["mock"] and not ev["propensity"]["verified"]:
        rep.warn(f"{label}: propensity chưa verified", "không được khẳng định nhân quả")
    policies = sorted({(r["method"], r["variant"] or "") for r in ev["results"]})
    rep.ok(("random", "") in policies and ("response", "") in policies and any(m == "uplift" for m, _ in policies),
           f"{label}: có đủ random, response và >=1 uplift variant", str(policies))
    bad = []
    for m, v in policies:
        rows = {r["target_k_pct"]: r for r in ev["results"] if (r["method"], r["variant"] or "") == (m, v)}
        for pct in grid:
            r = rows.get(pct)
            if not r:
                bad.append(f"thiếu {m}/{v}@{pct}%")
                continue
            k_exp = max(1, math.ceil(n * pct / 100))
            if r["k"] != k_exp:
                bad.append(f"{m}/{v}@{pct}: k={r['k']} != {k_exp}")
            if abs(r["k_pct"] - 100 * r["k"] / n) > 1e-6:
                bad.append(f"{m}/{v}@{pct}: k_pct sai")
            if r["selected_count"] > r["k"]:
                bad.append(f"{m}/{v}@{pct}: selected_count > k")
            if not (r["ci95_lower"] <= r["incremental_conversions_at_k"] <= r["ci95_upper"]):
                bad.append(f"{m}/{v}@{pct}: CI không chứa giá trị")
            if m == "random" and (r["delta_vs_random"] is not None or r["delta_vs_response"] is not None):
                bad.append(f"random@{pct}: delta phải null")
            if m == "response" and (r["delta_vs_random"] is None or r["delta_vs_response"] is not None):
                bad.append(f"response@{pct}: delta_vs_random bắt buộc, delta_vs_response null")
            if m == "uplift" and (r["delta_vs_random"] is None or r["delta_vs_response"] is None):
                bad.append(f"uplift/{v}@{pct}: thiếu delta")
            for dk in ("delta_vs_random", "delta_vs_response"):
                d = r[dk]
                if d and not (d["ci95_lower"] <= d["value"] <= d["ci95_upper"]):
                    bad.append(f"{m}/{v}@{pct}: {dk} CI không chứa value")
    rep.ok(not bad, f"{label}: results đủ lưới K & nhất quán", "; ".join(bad[:6]))
    cbad = [f"{c['method']}/{c['variant']}" for c in ev["qini_curves"]
            if len(c["x_pct"]) != len(c["y"]) or any(b <= a for a, b in zip(c["x_pct"], c["x_pct"][1:]))]
    rep.ok(not cbad, f"{label}: qini_curves x tăng dần & cùng độ dài y", str(cbad))
    rep.ok(len(ev["auuc"]) >= 1, f"{label}: có AUUC")
    dg = ev.get("diagnostics")
    if dg is None:
        if ev["mock"]:
            rep.warn(f"{label}: thiếu diagnostics")
        else:
            rep.ok(False, f"{label}: completed thật phải có diagnostics (CHOT_KY_THUAT §6)")
    else:
        ids = {q["id"] for q in dg["quality_checks"]}
        need = {f"Q{i}" for i in range(1, 8)}
        rep.ok(need <= ids, f"{label}: diagnostics có đủ quality_checks Q1..Q7", f"thiếu {sorted(need - ids)}")
        rc = dg["randomization_check"]
        rep.ok(rc["passed"] == (rc["max_abs_smd"] < 0.1), f"{label}: randomization_check.passed nhất quán với max_abs_smd")
        rep.ok(dg["ate"]["ci95_lower"] <= dg["ate"]["value"] <= dg["ate"]["ci95_upper"], f"{label}: ATE nằm trong CI")
        up_vars = {v for m, v in policies if m == "uplift"}
        cal_vars = {c["variant"] for c in dg["uplift_calibration"]}
        rep.ok(up_vars <= cal_vars, f"{label}: có uplift_calibration cho mọi uplift variant", f"{up_vars - cal_vars}")
        badc = [c["variant"] for c in dg["uplift_calibration"]
                if len(c["bins"]) != c["n_bins"] or [b["bin"] for b in c["bins"]] != list(range(1, c["n_bins"] + 1))]
        rep.ok(not badc, f"{label}: calibration bins đánh số 1..n_bins", str(badc))
    if ev["mock"]:
        rep.warn(f"{label}: đây là số liệu MOCK", "không dùng cho báo cáo")


# ================================================================= MODEL
def check_model(base: str) -> int:
    rep = Report()
    rep.section("M1 GET /health")
    r = http(base, "GET", "/health")
    rep.ok(r.status == 200, "HTTP 200", f"HTTP {r.status}")
    rep.schema(MODEL_URI, "ModelHealth", r.json, "/health")

    rep.section("M2 GET /v1/info")
    r = http(base, "GET", "/v1/info")
    rep.ok(r.status == 200, "HTTP 200", f"HTTP {r.status}")
    info = r.json
    if not rep.schema(MODEL_URI, "ModelInfo", info, "/v1/info"):
        return rep.finish()
    methods = {m["method"]: m for m in info["methods"]}
    rep.ok(set(methods) == {"random", "response", "uplift"}, "methods = random, response, uplift")
    up = methods.get("uplift", {})
    rep.ok(bool(up.get("variants")) and up.get("default_variant") in up.get("variants", []),
           "uplift có variants và default_variant nằm trong variants")
    rep.ok(any(f["required"] for f in info["features"]), "có ít nhất 1 required feature")
    names = [f["name"] for f in info["features"]]
    rep.ok(len(names) == len(set(names)), "tên feature không trùng")
    if info["mock"]:
        rep.warn("info.mock = true", "đây là Model MOCK")
    if not info["treatment"]["verified"]:
        rep.warn("treatment.verified = false", "chưa qua cổng G1")
    if not info["ready"]:
        rep.ok(False, "ready = true", "Model chưa sẵn sàng; các kiểm tra predict sẽ lỗi 503")
        return rep.finish()

    fsv = info["feature_schema_version"]
    feats = info["features"]
    req_names = [f["name"] for f in feats if f["required"]]
    custs = make_customers(feats, 50, seed=11)

    def predict(method, variant=None, customers=None, seed=42, **extra):
        body = {"method": method, "variant": variant, "seed": seed, "expected_feature_schema_version": fsv,
                "customers": customers if customers is not None else custs}
        body.update(extra)
        return http(base, "POST", "/v1/predict", body)

    rep.section("M3 POST /v1/predict — kết quả hợp lệ")
    combos = [("random", None), ("response", None)] + [("uplift", v) for v in [None, "default"] + up["variants"]]
    results = {}
    for m, v in combos:
        lbl = f"predict {m}/{v}"
        r = predict(m, v)
        if not rep.ok(r.status == 200, f"{lbl}: HTTP 200", f"HTTP {r.status} {r.text[:200]}"):
            continue
        j = r.json
        rep.schema(MODEL_URI, "PredictResponse", j, lbl)
        sc = j["scores"]
        rep.ok([s["customer_id"] for s in sc] == [c["customer_id"] for c in custs],
               f"{lbl}: đủ 1 score/khách, đúng thứ tự request")
        lo, hi = methods[m]["score_range"]
        rep.ok(all(isinstance(s["score"], (int, float)) and math.isfinite(s["score"]) and lo <= s["score"] <= hi
                   for s in sc), f"{lbl}: score hữu hạn trong [{lo},{hi}]")
        rep.ok(j["feature_schema_version"] == fsv and j["model_version"] == info["model_version"],
               f"{lbl}: model_version/feature_schema_version khớp /v1/info")
        rep.ok(j["score_type"] == methods[m]["score_type"], f"{lbl}: score_type khớp /v1/info")
        exp_var = (up["default_variant"] if v in (None, "default") else v) if m == "uplift" else None
        rep.ok(j["variant"] == exp_var, f"{lbl}: variant đã resolve = {exp_var}", f"nhận {j['variant']}")
        if m == "uplift":
            mism = [s["customer_id"] for s in sc if s["p_treated"] is not None and s["p_control"] is not None
                    and abs((s["p_treated"] - s["p_control"]) - s["score"]) > 1e-6]
            if mism:
                rep.warn(f"{lbl}: score != p_treated - p_control", str(mism[:3]))
        results[(m, v)] = sc

    rep.section("M3 — tính tái lập")
    if ("random", None) in results:
        r1 = results[("random", None)]
        rep.ok(all(abs(s["score"] - random_priority(42, s["customer_id"])) < 1e-12 for s in r1),
               "random dùng đúng công thức sha256(seed:customer_id) chuẩn")
        r2 = predict("random", None, customers=list(reversed(custs[:20])))
        if r2.status == 200:
            m1 = {s["customer_id"]: s["score"] for s in r1}
            rep.ok(all(m1[s["customer_id"]] == s["score"] for s in r2.json["scores"]),
                   "random không phụ thuộc batch/thứ tự")
        r3 = predict("random", None, seed=7)
        rep.ok(r3.status == 200 and [s["score"] for s in r3.json["scores"]] != [s["score"] for s in r1],
               "random đổi seed => đổi score")
    r = predict("uplift", "default")
    if ("uplift", "default") in results and r.status == 200:
        rep.ok([s["score"] for s in r.json["scores"]] == [s["score"] for s in results[("uplift", "default")]],
               "uplift gọi lại cùng input => cùng score (không train lại)")

    rep.section("M3 — null / key thừa / optional vắng mặt")
    c_null = [{"customer_id": "N1", "features": {n: None for n in req_names}}]
    r = predict("uplift", "default", customers=c_null)
    rep.ok(r.status == 200, "required key có mặt nhưng value=null => 200 (Model impute)", f"HTTP {r.status} {r.text[:150]}")
    c_zero = [{"customer_id": "Z1", "features": {n: 0 for n in req_names}}]
    r = predict("response", None, customers=c_zero)
    rep.ok(r.status == 200, "chỉ có required keys, value=0 => 200", f"HTTP {r.status}")
    ids = ["c1", "C1", " C1", "C1 ", "Ｃ1", "123", "0123"]
    r = predict("random", None, customers=[{"customer_id": i, "features": {n: 1.0 for n in req_names}} for i in ids])
    rep.ok(r.status == 200 and [s["customer_id"] for s in r.json["scores"]] == ids,
           "customer_id giữ nguyên (case-sensitive, không trim, không parse số)")

    rep.section("M3 — lỗi chuẩn")
    good = {n: 1.0 for n in req_names}
    expect_error(rep, predict("lookalike"), 400, "INVALID_METHOD", "method sai")
    expect_error(rep, predict("random", "t_learner"), 400, "INVALID_VARIANT", "random có variant")
    expect_error(rep, predict("response", "default"), 400, "INVALID_VARIANT", "response có variant")
    expect_error(rep, predict("uplift", "x_learner"), 400, "INVALID_VARIANT", "uplift variant sai")
    miss = dict(good)
    miss.pop(req_names[0])
    expect_error(rep, predict("uplift", None, customers=[{"customer_id": "A", "features": miss}]), 422,
                 "INVALID_FEATURE_SCHEMA", "thiếu required feature")
    for bad_val, nm in (("1.5", "string"), (True, "boolean"), ({"a": 1}, "object")):
        f = dict(good)
        f[req_names[0]] = bad_val
        expect_error(rep, predict("uplift", None, customers=[{"customer_id": "A", "features": f}]), 422,
                     "INVALID_FEATURE_SCHEMA", f"feature kiểu {nm}")
    expect_error(rep, predict("uplift", None, customers=[{"customer_id": "A", "features": good},
                                                          {"customer_id": "A", "features": good}]),
                 422, "DUPLICATE_CUSTOMER_ID", "trùng customer_id")
    expect_error(rep, predict("uplift", None, customers=[]), 422, "EMPTY_CUSTOMERS", "customers rỗng")
    big = [{"customer_id": f"B{i}", "features": good} for i in range(info["max_batch_size"] + 1)]
    expect_error(rep, predict("uplift", None, customers=big), 413, "BATCH_TOO_LARGE", "vượt max_batch_size")
    expect_error(rep, predict("uplift", None, expected_feature_schema_version="WRONG-VERSION"), 422,
                 "INVALID_FEATURE_SCHEMA", "expected_feature_schema_version lệch")
    expect_error(rep, http(base, "POST", "/v1/predict", raw=b"{not json"), 422, "INVALID_REQUEST_BODY",
                 "JSON hỏng")
    nan_body = ('{"method":"response","variant":null,"customers":[{"customer_id":"A","features":{"%s":NaN}}]}'
                % req_names[0]).encode()
    expect_error(rep, http(base, "POST", "/v1/predict", raw=nan_body), 422,
                 ["INVALID_REQUEST_BODY", "INVALID_FEATURE_SCHEMA"], "giá trị NaN")
    expect_error(rep, http(base, "POST", "/v1/predict", raw=b"method=random", ctype="text/plain"), 415,
                 "UNSUPPORTED_MEDIA_TYPE", "Content-Type sai")
    expect_error(rep, http(base, "GET", "/v1/predict"), 405, "METHOD_NOT_ALLOWED", "GET /v1/predict")
    expect_error(rep, http(base, "GET", "/v1/does-not-exist"), 404, "ROUTE_NOT_FOUND", "route không tồn tại")

    rep.section("M4 GET /v1/evaluation")
    r = http(base, "GET", "/v1/evaluation")
    rep.ok(r.status == 200, "HTTP 200", f"HTTP {r.status}")
    if r.json is not None:
        check_evaluation(rep, r.json, MODEL_URI, "/v1/evaluation")
    return rep.finish()


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", default="http://localhost:8001")
    a = ap.parse_args()
    print(f"Contract test: model service @ {a.url}")
    sys.exit(check_model(a.url))


if __name__ == "__main__":
    main()
