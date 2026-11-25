"""Model Service — 4 endpoint theo contracts/openapi-model.yaml.

    uvicorn app.main:app --host 0.0.0.0 --port 8001
"""
from __future__ import annotations

import json
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request

from . import errors, settings
from .scoring import SCORE_TYPES, registry
from .validation import parse_json_body, validate_predict

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")


@asynccontextmanager
async def lifespan(_: FastAPI):
    registry.load()          # nạp artifact MỘT lần khi khởi động
    yield


app = FastAPI(title="Uplift Model Service", version="1.1.0", lifespan=lifespan,
              docs_url="/docs", redoc_url=None)
errors.register(app)


@app.get("/health")
def health():
    return {"status": "ok", "ready": registry.ready,
            "model_version": registry.meta["model_version"] if registry.ready else None}


@app.get("/v1/info")
def info():
    return registry.info()


@app.post("/v1/predict")
async def predict(request: Request):
    body = parse_json_body(request.headers.get("content-type"), await request.body())
    m = registry.meta
    inp = validate_predict(body, ready=registry.ready, default_variant=m["default_variant"],
                           variants=["s_learner", "t_learner"], schema_version=m["feature_schema_version"],
                           features=registry.features, required=registry.features, max_batch=registry.max_batch)
    scores = registry.predict(inp.method, inp.variant, inp.seed, inp.customers)
    return {"method": inp.method, "variant": inp.variant, "model_version": m["model_version"],
            "feature_schema_version": m["feature_schema_version"], "score_type": SCORE_TYPES[inp.method],
            "scores": scores}


@app.get("/v1/evaluation")
def evaluation():
    p = settings.EVALUATION_REPORT_PATH
    if p.exists():
        return json.loads(p.read_text(encoding="utf-8"))
    import sys
    if str(settings.ROOT) not in sys.path:
        sys.path.insert(0, str(settings.ROOT))
    from uplift.report import pending_report
    return pending_report(registry.meta if registry.meta else None)
