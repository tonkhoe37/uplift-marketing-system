"""Kiểm tra body của POST /v1/predict theo đúng thứ tự trong hợp đồng API.

Thứ tự: 415 -> 422 body -> 503 chưa sẵn sàng -> 400 method -> 400 variant -> 422 seed
-> 422 schema version -> 422 rỗng -> 413 quá lớn -> từng khách (id, trùng, feature).
"""
from __future__ import annotations

import json
import math
from dataclasses import dataclass

from .errors import ApiErr


def _reject_constant(name):
    raise ValueError(f"Non-finite literal not allowed: {name}")


def parse_json_body(content_type: str | None, raw: bytes):
    ctype = (content_type or "").split(";")[0].strip().lower()
    if ctype != "application/json":
        raise ApiErr(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json")
    try:
        return json.loads(raw.decode("utf-8"), parse_constant=_reject_constant)
    except Exception:
        raise ApiErr(422, "INVALID_REQUEST_BODY", "Request body is not valid JSON")


def _is_int(v) -> bool:
    return isinstance(v, int) and not isinstance(v, bool)


def _is_finite_number(v) -> bool:
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


@dataclass
class PredictInput:
    method: str
    variant: str | None          # đã resolve (s_learner / t_learner) hoặc None
    seed: int
    customers: list[dict]


def validate_predict(body, *, ready: bool, default_variant: str, variants: list[str], schema_version: str,
                     features: list[str], required: list[str], max_batch: int) -> PredictInput:
    if not isinstance(body, dict):
        raise ApiErr(422, "INVALID_REQUEST_BODY", "Body must be a JSON object")
    if not ready:
        raise ApiErr(503, "MODEL_NOT_READY", "Model artifact is not loaded")

    method = body.get("method")
    if method not in ("random", "response", "uplift"):
        raise ApiErr(400, "INVALID_METHOD", "method must be one of random|response|uplift", {"field": "method"})
    variant = body.get("variant")
    if method in ("random", "response"):
        if variant is not None:
            raise ApiErr(400, "INVALID_VARIANT", f"variant must be null for method={method}", {"field": "variant"})
        resolved = None
    elif variant is None or variant == "default":
        resolved = default_variant
    elif variant in variants:
        resolved = variant
    else:
        raise ApiErr(400, "INVALID_VARIANT", "variant must be default|s_learner|t_learner", {"field": "variant"})

    seed = body.get("seed", 42)
    if not _is_int(seed):
        raise ApiErr(422, "INVALID_REQUEST_BODY", "seed must be an integer", {"field": "seed"})

    expected = body.get("expected_feature_schema_version")
    if expected is not None and expected != schema_version:
        raise ApiErr(422, "INVALID_FEATURE_SCHEMA", "feature_schema_version mismatch",
                     {"expected": expected, "actual": schema_version})

    customers = body.get("customers")
    if not isinstance(customers, list):
        raise ApiErr(422, "INVALID_REQUEST_BODY", "customers must be an array", {"field": "customers"})
    if len(customers) == 0:
        raise ApiErr(422, "EMPTY_CUSTOMERS", "customers must not be empty")
    if len(customers) > max_batch:
        raise ApiErr(413, "BATCH_TOO_LARGE", f"At most {max_batch} customers per request",
                     {"max": max_batch, "received": len(customers)})

    seen: set[str] = set()
    for c in customers:
        if not isinstance(c, dict) or not isinstance(c.get("customer_id"), str) or c["customer_id"] == "":
            raise ApiErr(422, "INVALID_REQUEST_BODY", "customer_id must be a non-empty string")
        cid = c["customer_id"]
        if cid in seen:
            raise ApiErr(422, "DUPLICATE_CUSTOMER_ID", f"Duplicate customer_id: {cid}", {"customer_id": cid})
        seen.add(cid)
        feats = c.get("features")
        if not isinstance(feats, dict):
            raise ApiErr(422, "INVALID_FEATURE_SCHEMA", "features must be an object", {"customer_id": cid})
        for name in required:
            if name not in feats:
                raise ApiErr(422, "INVALID_FEATURE_SCHEMA", f"Missing required feature: {name}",
                             {"customer_id": cid, "field": name})
        for name in features:
            if name in feats and feats[name] is not None and not _is_finite_number(feats[name]):
                raise ApiErr(422, "INVALID_FEATURE_SCHEMA", f"Feature {name} must be a finite number or null",
                             {"customer_id": cid, "field": name})
        # key thừa: bỏ qua
    return PredictInput(method=method, variant=resolved, seed=seed, customers=customers)
