import hashlib
import json
import math
from pathlib import Path

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

FIXTURES_DIR = Path(__file__).resolve().parent / "fixtures"

with open(FIXTURES_DIR / "model_info.json", encoding="utf-8") as f:
    MODEL_INFO = json.load(f)

with open(FIXTURES_DIR / "evaluation.json", encoding="utf-8") as f:
    EVALUATION_REPORT = json.load(f)

try:
    with open(FIXTURES_DIR / "predict_response.json", encoding="utf-8") as f:
        PREDICT_FIXTURE = json.load(f)
        FIXTURE_SCORES = {s["customer_id"]: s for s in PREDICT_FIXTURE.get("scores", [])}
except Exception:
    FIXTURE_SCORES = {}


def error_response(status: int, code: str, message: str, details: dict | None = None) -> JSONResponse:
    return JSONResponse(
        status_code=status,
        content={"error": {"code": code, "message": message, "details": details if details is not None else {}}},
    )


app = FastAPI(
    title="Uplift Model Service (Mock)",
    version="1.1.0",
    description="Contract-compatible mock Model Service for independent development.",
)


@app.exception_handler(StarletteHTTPException)
async def http_error_handler(request: Request, exc: StarletteHTTPException) -> JSONResponse:
    if exc.status_code == 404:
        return error_response(404, "ROUTE_NOT_FOUND", f"No route for {request.url.path}")
    if exc.status_code == 405:
        return error_response(405, "METHOD_NOT_ALLOWED", "Method not allowed")
    return error_response(exc.status_code, "INVALID_REQUEST_PARAM", str(exc.detail))


@app.exception_handler(RequestValidationError)
async def validation_error_handler(request: Request, exc: RequestValidationError) -> JSONResponse:
    return error_response(422, "INVALID_REQUEST_BODY", "Invalid request body")


@app.exception_handler(Exception)
async def unexpected_error_handler(request: Request, exc: Exception) -> JSONResponse:
    return error_response(500, "INTERNAL_ERROR", "Internal server error")


@app.get("/health")
def health():
    return {
        "status": "ok",
        "ready": True,
        "model_version": MODEL_INFO.get("model_version", "mock-2026.11.20"),
    }


@app.get("/v1/info")
def info():
    return MODEL_INFO


@app.post("/v1/predict")
async def predict(request: Request):
    media_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if media_type != "application/json":
        return error_response(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json")
    try:
        body = await request.json()
    except Exception:
        return error_response(422, "INVALID_REQUEST_BODY", "Malformed JSON")
    if not isinstance(body, dict):
        return error_response(422, "INVALID_REQUEST_BODY", "Body must be an object")

    method = body.get("method")
    if method not in ("random", "response", "uplift"):
        return error_response(400, "INVALID_METHOD", f"Invalid method: {method}")

    variant = body.get("variant")
    if method != "uplift" and variant is not None:
        return error_response(400, "INVALID_VARIANT", "variant is only allowed for uplift method")
    if method == "uplift" and variant not in (None, "default", "s_learner", "t_learner"):
        return error_response(400, "INVALID_VARIANT", f"Invalid variant: {variant}")

    expected_schema = body.get("expected_feature_schema_version")
    if expected_schema is not None and expected_schema != MODEL_INFO["feature_schema_version"]:
        return error_response(422, "INVALID_FEATURE_SCHEMA", "Feature schema version mismatch")

    customers = body.get("customers")
    if not isinstance(customers, list):
        return error_response(422, "INVALID_REQUEST_BODY", "customers must be an array")
    if not customers:
        return error_response(422, "EMPTY_CUSTOMERS", "customers must not be empty")
    if len(customers) > 1000:
        return error_response(413, "BATCH_TOO_LARGE", "Maximum 1000 customers per predict batch")

    seed = body.get("seed", 42)
    if type(seed) is not int:
        return error_response(422, "INVALID_REQUEST_BODY", "seed must be an integer")

    required_features = [f["name"] for f in MODEL_INFO.get("features", []) if f.get("required")]

    scores = []
    resolved_variant = "t_learner" if method == "uplift" and variant in (None, "default") else variant

    for order, c in enumerate(customers):
        if not isinstance(c, dict) or "customer_id" not in c or not isinstance(c["customer_id"], str):
            return error_response(422, "INVALID_REQUEST_BODY", f"customers[{order}] invalid customer_id")
        cid = c["customer_id"]
        features = c.get("features")
        if not isinstance(features, dict):
            return error_response(422, "INVALID_FEATURE_SCHEMA", "features must be an object", {"customer_id": cid})
        for req in required_features:
            if req not in features:
                return error_response(
                    422, "INVALID_FEATURE_SCHEMA", f"Missing required feature: {req}",
                    {"customer_id": cid, "field": req},
                )

        if method == "uplift" and resolved_variant == "t_learner" and seed == 42 and cid in FIXTURE_SCORES:
            scores.append(FIXTURE_SCORES[cid])
            continue

        feat_sum = sum(float(features.get(f"f{i}") or 0.0) for i in range(10))
        feat_alt = sum(float(features.get(f"f{i}") or 0.0) * ((-1) ** i) for i in range(10))
        hash_val = int(hashlib.md5(f"{seed}:{cid}".encode("utf-8")).hexdigest()[:8], 16)
        noise = (hash_val % 1000) / 1000.0 - 0.5

        if method == "uplift":
            z_t = 0.2 * feat_sum + 0.1 * noise
            z_c = 0.2 * feat_alt - 0.1 * noise
            p_treated = 1.0 / (1.0 + math.exp(-max(-10.0, min(10.0, z_t))))
            p_control = 1.0 / (1.0 + math.exp(-max(-10.0, min(10.0, z_c))))
            score = p_treated - p_control
            scores.append({
                "customer_id": cid,
                "score": score,
                "p_treated": p_treated,
                "p_control": p_control,
            })
        elif method == "response":
            z = 0.15 * feat_sum + 0.1 * noise
            score = 1.0 / (1.0 + math.exp(-max(-10.0, min(10.0, z))))
            scores.append({
                "customer_id": cid,
                "score": score,
                "p_treated": None,
                "p_control": None,
            })
        else:  # random
            score = (hash_val % 100000) / 100000.0
            scores.append({
                "customer_id": cid,
                "score": score,
                "p_treated": None,
                "p_control": None,
            })

    score_type_map = {
        "random": "random_priority",
        "response": "conversion_probability",
        "uplift": "uplift_probability_delta",
    }

    return {
        "model_version": MODEL_INFO["model_version"],
        "feature_schema_version": MODEL_INFO["feature_schema_version"],
        "method": method,
        "variant": resolved_variant,
        "score_type": score_type_map[method],
        "scores": scores,
    }


@app.get("/v1/evaluation")
def evaluation():
    return EVALUATION_REPORT
