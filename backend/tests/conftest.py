import sys
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

MOCK_MODEL_DIR = Path(__file__).resolve().parents[2] / "mock-model"
if str(MOCK_MODEL_DIR) not in sys.path:
    sys.path.insert(0, str(MOCK_MODEL_DIR))

import main as mock_model_module
from app.main import create_app


@pytest.fixture
def mock_model_app():
    return mock_model_module.app


@pytest.fixture
def client(mock_model_app):
    app = create_app()
    transport = httpx.ASGITransport(app=mock_model_app)
    with TestClient(app) as test_client:
        test_client.app.state.model_client = httpx.AsyncClient(
            transport=transport, base_url="http://localhost:8001"
        )
        yield test_client


def make_valid_customer(cid: str, eligible: bool = True, f3_null: bool = False):
    features = {f"f{i}": float(i) * 0.1 for i in range(12)}
    if f3_null:
        features["f3"] = None
    return {
        "customer_id": cid,
        "eligible": eligible,
        "features": features,
    }

