from unittest.mock import patch

import httpx
import pytest
from fastapi.testclient import TestClient

from app.errors import ApiError
from app.model_client import model_request


def test_health_all_ok(client: TestClient):
    res = client.get("/api/v1/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    assert data["database"] == "ok"
    assert data["model_service"] == {"reachable": True, "ready": True}


def test_health_model_unreachable(client: TestClient):
    async def mock_fail(*args, **kwargs):
        raise ApiError(503, "MODEL_NOT_READY", "Unreachable")

    with patch("app.api.model_request", side_effect=mock_fail):
        res = client.get("/api/v1/health")
    assert res.status_code == 200
    data = res.json()
    assert data["status"] == "ok"
    assert data["model_service"] == {"reachable": False, "ready": False}


def test_config_endpoint_success(client: TestClient):
    res = client.get("/api/v1/config")
    assert res.status_code == 200
    data = res.json()
    assert data["model_ready"] is True
    assert data["mock_model"] is True
    assert data["model_version"] == "mock-2026.11.20"
    assert data["feature_schema_version"] == "MOCK-fs-1"
    assert data["limits"] == {"max_customers_per_batch": 5000, "max_k": 5000}
    assert data["defaults"] == {
        "seed": 42,
        "budget": {"k": None, "k_pct": 20},
        "method": "uplift",
        "variant": "default",
    }
    assert len(data["features"]) > 0
    assert len(data["methods"]) > 0
    assert data["treatment"]["treatment_id"] == "T_MOCK"


def test_config_model_not_ready(client: TestClient):
    async def mock_not_ready(*args, **kwargs):
        return {
            "service": "uplift-model-service",
            "model_version": "mock-2026.11.20",
            "feature_schema_version": "MOCK-fs-1",
            "outcome": "conversion",
            "mock": True,
            "ready": False,  # Not ready!
            "dataset": {"name": "TEST", "version": None, "source_url": None},
            "treatment": {"treatment_id": "T_MOCK", "treatment_code": "1", "control_code": "0", "label": "test", "verified": False},
            "features": [{"name": "f0", "type": "number", "required": True}],
            "methods": [{"method": "uplift", "variants": ["t_learner"], "default_variant": "t_learner", "score_type": "uplift_probability_delta", "score_range": [-1, 1]}],
            "max_batch_size": 1000,
        }

    with patch("app.api.model_request", side_effect=mock_not_ready):
        res = client.get("/api/v1/config")
    assert res.status_code == 503
    assert res.json()["error"]["code"] == "MODEL_NOT_READY"


def test_evaluation_passthrough(client: TestClient):
    res = client.get("/api/v1/evaluation")
    assert res.status_code == 200
    data = res.json()
    assert data["evaluation_status"] == "completed"
    assert data["mock"] is True
    assert "results" in data


def test_model_client_timeout_mapping():
    async def run():
        async with httpx.AsyncClient() as c:
            with patch.object(c, "request", side_effect=httpx.TimeoutException("timeout")):
                with pytest.raises(ApiError) as exc_info:
                    await model_request(c, "GET", "/health")
                assert exc_info.value.status == 503
                assert exc_info.value.code == "MODEL_TIMEOUT"

    import anyio
    anyio.run(run)


def test_model_client_connection_error_mapping():
    async def run():
        async with httpx.AsyncClient() as c:
            with patch.object(c, "request", side_effect=httpx.ConnectError("refused")):
                with pytest.raises(ApiError) as exc_info:
                    await model_request(c, "GET", "/health")
                assert exc_info.value.status == 503
                assert exc_info.value.code == "MODEL_NOT_READY"

    import anyio
    anyio.run(run)


def test_model_client_bad_json_mapping():
    async def run():
        mock_resp = httpx.Response(200, content=b"invalid json")
        async with httpx.AsyncClient() as c:
            with patch.object(c, "request", return_value=mock_resp):
                with pytest.raises(ApiError) as exc_info:
                    await model_request(c, "GET", "/health")
                assert exc_info.value.status == 502
                assert exc_info.value.code == "MODEL_BAD_RESPONSE"

    import anyio
    anyio.run(run)
