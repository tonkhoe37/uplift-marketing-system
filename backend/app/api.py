import csv
import io
import math
from uuid import uuid4

import httpx
from fastapi import APIRouter, Depends, Request
from fastapi.responses import Response
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.database import get_session
from app.batch_statistics import summarize_features
from app.errors import ApiError
from app.model_client import model_request, required, validate_info
from app.models import Allocation, AllocationResult, Batch, BatchCustomer, Campaign, utc_now

router = APIRouter(prefix="/api/v1")


def fail(status: int, code: str, message: str, details: dict | None = None):
    raise ApiError(status, code, message, details)


def object_value(value, field: str) -> dict:
    if not isinstance(value, dict):
        fail(422, "INVALID_REQUEST_BODY", f"{field} must be an object", {"field": field})
    return value


def string_value(data: dict, key: str, *, max_length: int | None = None) -> str:
    value = data.get(key)
    if not isinstance(value, str) or not value or (max_length is not None and len(value) > max_length):
        fail(422, "INVALID_REQUEST_BODY", f"Invalid {key}", {"field": key})
    return value


async def json_body(request: Request) -> dict:
    media_type = request.headers.get("content-type", "").split(";", 1)[0].strip().lower()
    if media_type != "application/json":
        fail(415, "UNSUPPORTED_MEDIA_TYPE", "Content-Type must be application/json")
    try:
        return object_value(await request.json(), "body")
    except ValueError as exc:
        raise ApiError(422, "INVALID_REQUEST_BODY", "Malformed JSON") from exc


def parse_budget(value) -> dict:
    if not isinstance(value, dict) or "k" not in value or "k_pct" not in value:
        fail(400, "INVALID_BUDGET", "Budget requires k and k_pct")
    k, pct = value["k"], value["k_pct"]
    if (k is None) == (pct is None):
        fail(400, "INVALID_BUDGET", "Specify exactly one of budget.k or budget.k_pct")
    if k is not None and (type(k) is not int or not 1 <= k <= 5000):
        fail(400, "INVALID_BUDGET", "budget.k must be an integer in [1, 5000]", {"field": "budget.k"})
    if pct is not None and (type(pct) not in (int, float) or not math.isfinite(pct) or not 0 < pct <= 100):
        fail(400, "INVALID_BUDGET", "budget.k_pct must be a number in (0, 100]", {"field": "budget.k_pct"})
    return {"k": k, "k_pct": pct}


def batch_data(batch: Batch) -> dict:
    return {key: getattr(batch, key) for key in ("batch_id", "name", "feature_schema_version", "total_customers", "eligible_customers", "created_at")}


def campaign_data(campaign: Campaign) -> dict:
    return {key: getattr(campaign, key) for key in ("campaign_id", "name", "description", "treatment_id", "budget", "created_at")}


SUMMARY_FIELDS = ("allocation_id", "campaign_id", "batch_id", "status", "created_at", "approved_at", "method", "variant", "seed", "model_version", "feature_schema_version", "score_type", "mock_model", "budget", "k_effective", "total_customers", "eligible_customers", "selected_count")
RESULT_FIELDS = ("customer_id", "eligible", "score", "p_treated", "p_control", "rank", "selected", "reason")


def allocation_summary(allocation: Allocation) -> dict:
    return {key: getattr(allocation, key) for key in SUMMARY_FIELDS}


def allocation_data(allocation: Allocation) -> dict:
    results = allocation.results
    return {
        **allocation_summary(allocation),
        "stats": allocation.stats,
        "selected_customers": [{"customer_id": r.customer_id, "rank": r.rank, "score": r.score} for r in sorted((r for r in results if r.selected), key=lambda r: r.rank)],
        "all_customers": [{key: getattr(r, key) for key in RESULT_FIELDS} for r in results],
    }


def get_or_404(session: Session, cls, identifier: str):
    record = session.get(cls, identifier)
    if record is None:
        fail(404, "NOT_FOUND", f"{cls.__name__} not found", {"id": identifier})
    return record


async def model_info(client: httpx.AsyncClient) -> dict:
    info = validate_info(await model_request(client, "GET", "/v1/info"))
    if not info["ready"]:
        fail(503, "MODEL_NOT_READY", "Model is not ready")
    return info


@router.get("/health")
async def health(request: Request):
    try:
        with request.app.state.session_factory() as session:
            session.execute(text("SELECT 1"))
        database = "ok"
    except Exception:
        database = "error"
    try:
        data = await model_request(request.app.state.model_client, "GET", "/health")
        reachable = data.get("status") == "ok" and type(data.get("ready")) is bool
        ready = reachable and data["ready"]
    except ApiError:
        reachable = ready = False
    return {"status": "ok", "database": database, "model_service": {"reachable": reachable, "ready": ready}}


@router.get("/config")
async def config(request: Request):
    info = await model_info(request.app.state.model_client)
    return {
        "model_ready": info["ready"], "mock_model": info["mock"],
        "model_version": info["model_version"], "feature_schema_version": info["feature_schema_version"],
        "dataset": info["dataset"], "treatment": info["treatment"], "outcome": info["outcome"],
        "methods": info["methods"], "features": info["features"],
        "limits": {"max_customers_per_batch": 5000, "max_k": 5000},
        "defaults": {"seed": 42, "budget": {"k": None, "k_pct": 20}, "method": "uplift", "variant": "default"},
    }


@router.post("/candidate-batches", status_code=201)
async def create_batch(request: Request, session: Session = Depends(get_session)):
    body = await json_body(request)
    name = string_value(body, "name", max_length=200)
    customers = body.get("customers")
    if not isinstance(customers, list):
        fail(422, "INVALID_REQUEST_BODY", "customers must be an array")
    if not customers:
        fail(422, "EMPTY_CUSTOMERS", "customers must not be empty")
    if len(customers) > 5000:
        fail(413, "BATCH_TOO_LARGE", "Maximum 5000 customers per batch")
    info = await model_info(request.app.state.model_client)
    version = info["feature_schema_version"]
    if "expected_feature_schema_version" in body:
        expected = body["expected_feature_schema_version"]
        if not isinstance(expected, str) or expected != version:
            fail(422, "INVALID_FEATURE_SCHEMA", "Feature schema version mismatch")
    feature_names = {spec["name"] for spec in info["features"]}
    required_names = [spec["name"] for spec in info["features"] if spec["required"]]
    seen = set()
    records = []
    for order, raw in enumerate(customers):
        customer = object_value(raw, f"customers[{order}]")
        customer_id = string_value(customer, "customer_id", max_length=128)
        if customer_id in seen:
            fail(422, "DUPLICATE_CUSTOMER_ID", f"Duplicate customer_id: {customer_id}", {"customer_id": customer_id})
        seen.add(customer_id)
        eligible = customer.get("eligible", True)
        if type(eligible) is not bool:
            fail(422, "INVALID_REQUEST_BODY", "eligible must be a boolean", {"customer_id": customer_id, "field": "eligible"})
        features = customer.get("features")
        if not isinstance(features, dict):
            fail(422, "INVALID_FEATURE_SCHEMA", "features must be an object", {"customer_id": customer_id, "field": "features"})
        for req_name in required_names:
            if req_name not in features:
                fail(422, "INVALID_FEATURE_SCHEMA", f"Missing required feature: {req_name}", {"customer_id": customer_id, "field": req_name})
        accepted = {}
        for key, value in features.items():
            if key not in feature_names:
                continue
            if value is not None and (type(value) not in (int, float) or not math.isfinite(value)):
                fail(422, "INVALID_FEATURE_SCHEMA", f"Invalid feature: {key}", {"customer_id": customer_id, "field": key})
            accepted[key] = value
        records.append((customer_id, eligible, accepted, order))
    batch = Batch(batch_id="bat_" + uuid4().hex[:12], name=name, feature_schema_version=version,
                  total_customers=len(records), eligible_customers=sum(c[1] for c in records), created_at=utc_now())
    session.add(batch)
    session.add_all(BatchCustomer(batch_id=batch.batch_id, customer_id=cid, eligible=eligible, features=features, input_order=order)
                    for cid, eligible, features, order in records)
    session.commit()
    return batch_data(batch)


@router.get("/candidate-batches")
def list_batches(session: Session = Depends(get_session)):
    batches = session.scalars(select(Batch).order_by(Batch.created_at.desc(), Batch.batch_id.desc())).all()
    return {"items": [batch_data(batch) for batch in batches]}


@router.get("/candidate-batches/{batch_id}")
def get_batch(batch_id: str, session: Session = Depends(get_session)):
    return batch_data(get_or_404(session, Batch, batch_id))


@router.get("/candidate-batches/{batch_id}/statistics")
def get_batch_statistics(batch_id: str, session: Session = Depends(get_session)):
    batch = get_or_404(session, Batch, batch_id)
    return summarize_features([customer.features for customer in batch.customers])


@router.post("/campaigns", status_code=201)
async def create_campaign(request: Request, session: Session = Depends(get_session)):
    body = await json_body(request)
    name = string_value(body, "name", max_length=200)
    treatment_id = string_value(body, "treatment_id")
    description = body.get("description")
    if description is not None and (not isinstance(description, str) or len(description) > 2000):
        fail(422, "INVALID_REQUEST_BODY", "Invalid description")
    budget = parse_budget(body.get("budget"))
    info = await model_info(request.app.state.model_client)
    if treatment_id != info["treatment"]["treatment_id"]:
        fail(400, "INVALID_TREATMENT", "Treatment is not supported", {"treatment_id": treatment_id})
    campaign = Campaign(campaign_id="cmp_" + uuid4().hex[:12], name=name, description=description,
                        treatment_id=treatment_id, budget=budget, created_at=utc_now())
    session.add(campaign)
    session.commit()
    return campaign_data(campaign)


@router.get("/campaigns")
def list_campaigns(session: Session = Depends(get_session)):
    campaigns = session.scalars(select(Campaign).order_by(Campaign.created_at.desc(), Campaign.campaign_id.desc())).all()
    return {"items": [campaign_data(campaign) for campaign in campaigns]}


@router.get("/campaigns/{campaign_id}")
def get_campaign(campaign_id: str, session: Session = Depends(get_session)):
    return campaign_data(get_or_404(session, Campaign, campaign_id))


def validate_prediction(data: dict, chunk: list[BatchCustomer], *, info: dict, method: str, variant: str | None,
                        method_spec: dict, previous_metadata: tuple | None) -> tuple[tuple, list[dict]]:
    expected_variant = method_spec["default_variant"] if variant in (None, "default") and method == "uplift" else variant
    if method != "uplift":
        expected_variant = None
    if data.get("method") != method or data.get("variant") != expected_variant:
        fail(502, "MODEL_BAD_RESPONSE", "Model method or resolved variant mismatch")
    model_version = required(data, "model_version", str)
    schema_version = required(data, "feature_schema_version", str)
    score_type = required(data, "score_type", str)
    if not model_version or schema_version != info["feature_schema_version"] or model_version != info["model_version"] or score_type != method_spec["score_type"]:
        fail(502, "MODEL_BAD_RESPONSE", "Model prediction metadata mismatch")
    metadata = (method, expected_variant, model_version, schema_version, score_type)
    if previous_metadata is not None and metadata != previous_metadata:
        fail(502, "MODEL_BAD_RESPONSE", "Model prediction metadata changed between chunks")
    scores = required(data, "scores", list)
    if len(scores) != len(chunk):
        fail(502, "MODEL_BAD_RESPONSE", "Model score count mismatch")
    low, high = method_spec["score_range"]
    for expected, prediction in zip(chunk, scores):
        if not isinstance(prediction, dict) or prediction.get("customer_id") != expected.customer_id:
            fail(502, "MODEL_BAD_RESPONSE", "Model score customer order mismatch")
        for field in ("score", "p_treated", "p_control"):
            if field not in prediction:
                fail(502, "MODEL_BAD_RESPONSE", f"Model score missing {field}")
            value = prediction[field]
            if field == "score":
                if type(value) not in (int, float) or not math.isfinite(value) or not low <= value <= high:
                    fail(502, "MODEL_BAD_RESPONSE", "Model score outside supported range")
            elif value is not None and (type(value) not in (int, float) or not math.isfinite(value) or not 0 <= value <= 1):
                fail(502, "MODEL_BAD_RESPONSE", f"Model {field} outside probability range")
        if method == "uplift" and (prediction["p_treated"] is None or prediction["p_control"] is None):
            fail(502, "MODEL_BAD_RESPONSE", "Uplift prediction missing probabilities")
        if method != "uplift" and (prediction["p_treated"] is not None or prediction["p_control"] is not None):
            fail(502, "MODEL_BAD_RESPONSE", "Unexpected prediction probabilities")
    return metadata, scores


@router.post("/allocations", status_code=201)
async def create_allocation(request: Request, session: Session = Depends(get_session)):
    body = await json_body(request)
    campaign_id = string_value(body, "campaign_id")
    batch_id = string_value(body, "batch_id")
    method = body.get("method")
    if method not in ("random", "response", "uplift"):
        fail(400, "INVALID_METHOD", "Invalid method")
    variant = body.get("variant")
    if (method != "uplift" and variant is not None) or (method == "uplift" and variant not in (None, "default", "s_learner", "t_learner")):
        fail(400, "INVALID_VARIANT", "Invalid variant for method")
    seed = body.get("seed", 42)
    if type(seed) is not int:
        fail(422, "INVALID_REQUEST_BODY", "seed must be an integer", {"field": "seed"})
    campaign = get_or_404(session, Campaign, campaign_id)
    batch = get_or_404(session, Batch, batch_id)
    budget = parse_budget(body["budget"] if body.get("budget") is not None else campaign.budget)
    info = await model_info(request.app.state.model_client)
    if batch.feature_schema_version != info["feature_schema_version"]:
        fail(422, "INVALID_FEATURE_SCHEMA", "Feature schema version mismatch")
    if not batch.eligible_customers:
        fail(400, "INVALID_REQUEST_PARAM", "No eligible customers in batch")
    method_spec = next((spec for spec in info["methods"] if spec["method"] == method), None)
    if method_spec is None:
        fail(400, "INVALID_METHOD", "Method is not supported by model")
    if method == "uplift" and variant not in (None, "default") and variant not in method_spec["variants"]:
        fail(400, "INVALID_VARIANT", "Variant is not supported by model")
    customers = batch.customers
    eligible = [customer for customer in customers if customer.eligible]
    scores_by_id = {}
    metadata = None
    for offset in range(0, len(eligible), min(1000, info["max_batch_size"])):
        chunk = eligible[offset:offset + min(1000, info["max_batch_size"])]
        payload = {
            "method": method, "variant": variant if method == "uplift" else None,
            "seed": seed, "expected_feature_schema_version": batch.feature_schema_version,
            "customers": [{"customer_id": c.customer_id, "features": c.features} for c in chunk],
        }
        prediction = await model_request(request.app.state.model_client, "POST", "/v1/predict", payload)
        metadata, scores = validate_prediction(prediction, chunk, info=info, method=method,
                                               variant=variant, method_spec=method_spec, previous_metadata=metadata)
        scores_by_id.update((score["customer_id"], score) for score in scores)
    effective_k = budget["k"] if budget["k"] is not None else max(1, math.ceil(len(eligible) * budget["k_pct"] / 100))
    ranked = sorted(eligible, key=lambda c: (-scores_by_id[c.customer_id]["score"], c.customer_id))
    if method == "uplift":
        ranked = [c for c in ranked if scores_by_id[c.customer_id]["score"] > 0]
    selected = ranked[:effective_k]
    ranks = {customer.customer_id: rank for rank, customer in enumerate(selected, 1)}
    selected_scores = [scores_by_id[c.customer_id]["score"] for c in selected]
    stats = {
        "average_selected_score": sum(selected_scores) / len(selected_scores) if selected_scores else None,
        "min_selected_score": min(selected_scores) if selected_scores else None,
        "max_selected_score": max(selected_scores) if selected_scores else None,
        "positive_score_count": sum(p["score"] > 0 for p in scores_by_id.values()) if method == "uplift" else None,
    }
    allocation = Allocation(
        allocation_id="alc_" + uuid4().hex[:12], campaign_id=campaign_id, batch_id=batch_id,
        status="draft", created_at=utc_now(), approved_at=None, method=method, variant=metadata[1],
        seed=seed, model_version=metadata[2], feature_schema_version=metadata[3], score_type=metadata[4],
        mock_model=info["mock"], budget=budget, k_effective=effective_k,
        total_customers=batch.total_customers, eligible_customers=len(eligible), selected_count=len(selected), stats=stats,
    )
    session.add(allocation)
    for customer in customers:
        prediction = scores_by_id.get(customer.customer_id)
        rank = ranks.get(customer.customer_id)
        reason = "not_eligible" if not customer.eligible else ("selected" if rank is not None else (
            "score_not_positive" if method == "uplift" and prediction["score"] <= 0 else "below_top_k"))
        session.add(AllocationResult(
            allocation_id=allocation.allocation_id, customer_id=customer.customer_id,
            input_order=customer.input_order, eligible=customer.eligible,
            score=prediction["score"] if prediction else None,
            p_treated=prediction["p_treated"] if prediction else None,
            p_control=prediction["p_control"] if prediction else None,
            rank=rank, selected=rank is not None, reason=reason,
        ))
    session.commit()
    return allocation_data(allocation)


@router.get("/allocations")
def list_allocations(campaign_id: str | None = None, batch_id: str | None = None,
                     session: Session = Depends(get_session)):
    query = select(Allocation)
    if campaign_id is not None:
        query = query.where(Allocation.campaign_id == campaign_id)
    if batch_id is not None:
        query = query.where(Allocation.batch_id == batch_id)
    records = session.scalars(query.order_by(Allocation.created_at.desc(), Allocation.allocation_id.desc())).all()
    return {"items": [allocation_summary(record) for record in records]}


@router.get("/allocations/{allocation_id}")
def get_allocation(allocation_id: str, session: Session = Depends(get_session)):
    return allocation_data(get_or_404(session, Allocation, allocation_id))


@router.post("/allocations/{allocation_id}/approve")
def approve_allocation(allocation_id: str, session: Session = Depends(get_session)):
    allocation = get_or_404(session, Allocation, allocation_id)
    if allocation.status != "approved":
        allocation.status = "approved"
        allocation.approved_at = utc_now()
        session.commit()
    return allocation_summary(allocation)


@router.get("/allocations/{allocation_id}/export")
def export_allocation(allocation_id: str, scope: str = "all", session: Session = Depends(get_session)):
    if scope not in ("all", "selected"):
        fail(400, "INVALID_REQUEST_PARAM", "scope must be all or selected", {"field": "scope"})
    allocation = get_or_404(session, Allocation, allocation_id)
    output = io.StringIO(newline="")
    writer = csv.writer(output, lineterminator="\r\n")
    if scope == "selected":
        writer.writerow(("rank", "customer_id", "score"))
        for result in sorted((r for r in allocation.results if r.selected), key=lambda r: r.rank):
            writer.writerow((result.rank, result.customer_id, result.score))
    else:
        writer.writerow(("customer_id", "eligible", "score", "p_treated", "p_control", "rank", "selected", "reason"))
        for result in allocation.results:
            writer.writerow((result.customer_id, str(result.eligible).lower(), result.score, result.p_treated,
                             result.p_control, result.rank, str(result.selected).lower(), result.reason))
    return Response(output.getvalue(), media_type="text/csv; charset=utf-8")


@router.get("/evaluation")
async def evaluation(request: Request):
    return await model_request(request.app.state.model_client, "GET", "/v1/evaluation")
