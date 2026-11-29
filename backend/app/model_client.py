import os
from typing import Any

import httpx

from app.errors import ApiError


def _bad(message: str) -> ApiError:
    return ApiError(502, "MODEL_BAD_RESPONSE", message)


def model_base_url() -> str:
    return os.getenv("MODEL_BASE_URL", "http://localhost:8001").rstrip("/")


async def model_request(client: httpx.AsyncClient, method: str, path: str, payload: dict | None = None) -> dict:
    try:
        response = await client.request(method, model_base_url() + path, json=payload, timeout=30.0)
    except httpx.TimeoutException as exc:
        raise ApiError(503, "MODEL_TIMEOUT", "Model did not respond within 30 seconds") from exc
    except httpx.RequestError as exc:
        raise ApiError(503, "MODEL_NOT_READY", "Model is not ready") from exc
    try:
        data = response.json()
    except ValueError as exc:
        raise _bad("Model returned invalid JSON") from exc
    if not 200 <= response.status_code < 300:
        if (not isinstance(data, dict) or not isinstance(data.get("error"), dict)
                or not isinstance(data["error"].get("code"), str)
                or not isinstance(data["error"].get("message"), str)
                or not isinstance(data["error"].get("details"), dict)):
            raise _bad("Model returned an invalid error")
        err = data["error"]
        raise ApiError(response.status_code, err["code"], err["message"], err["details"])
    if not isinstance(data, dict):
        raise _bad("Model returned an invalid response")
    return data


def required(data: dict, key: str, kind: type, *, allow_none: bool = False) -> Any:
    value = data.get(key)
    if (value is None and allow_none) or (isinstance(value, kind) and (kind is not int or type(value) is int)):
        return value
    raise _bad(f"Model response missing or invalid {key}")


def validate_info(data: dict) -> dict:
    for key in ("service", "model_version", "feature_schema_version", "outcome"):
        required(data, key, str)
    for key in ("mock", "ready"):
        required(data, key, bool)
    required(data, "dataset", dict)
    treatment = required(data, "treatment", dict)
    for key in ("treatment_id", "treatment_code", "control_code", "label"):
        required(treatment, key, str)
    required(treatment, "verified", bool)
    features = required(data, "features", list)
    methods = required(data, "methods", list)
    max_batch_size = required(data, "max_batch_size", int)
    if not 1 <= max_batch_size <= 1000 or not features or not methods:
        raise _bad("Model metadata is invalid")
    for item in features:
        if not isinstance(item, dict):
            raise _bad("Model feature specification is invalid")
        required(item, "name", str)
        if item.get("type") != "number":
            raise _bad("Model feature type is invalid")
        required(item, "required", bool)
    for item in methods:
        if not isinstance(item, dict):
            raise _bad("Model method specification is invalid")
        method = required(item, "method", str)
        if method not in ("random", "response", "uplift"):
            raise _bad("Model method is invalid")
        required(item, "variants", list)
        required(item, "default_variant", str, allow_none=True)
        required(item, "score_type", str)
        score_range = required(item, "score_range", list)
        if len(score_range) != 2 or any(type(x) not in (float, int) for x in score_range) or score_range[0] > score_range[1]:
            raise _bad("Model score range is invalid")
    return data
