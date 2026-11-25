"""Fixture chung: sinh dữ liệu nhỏ, train nhanh, tạo artifact tạm cho test API."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import pytest

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

FEATURES = [f"f{i}" for i in range(12)]


def make_data(n: int = 20000, seed: int = 0) -> pd.DataFrame:
    rng = np.random.default_rng(seed)
    X = rng.normal(size=(n, 12)).astype(np.float32)
    T = (rng.random(n) < 0.85).astype(np.int8)
    logit = -3 + 0.8 * X[:, 0] + T * np.clip(0.9 * X[:, 3], -0.5, 2.5)
    Y = (rng.random(n) < 1 / (1 + np.exp(-logit))).astype(np.int8)
    df = pd.DataFrame(X, columns=FEATURES)
    df["T"], df["Y"] = T, Y
    df.insert(0, "row_id", np.arange(n, dtype=np.int64))
    return df


@pytest.fixture(scope="session")
def small_data():
    return make_data()


@pytest.fixture(scope="session")
def trained(small_data):
    from uplift.data import xty
    from uplift.models import ResponseModel, SLearner, TLearner
    X, T, Y = xty(small_data, FEATURES)
    return {"response": ResponseModel("lr", {"C": 1.0}).fit(X, T, Y),
            "s_learner": SLearner("lr", {"C": 1.0}).fit(X, T, Y),
            "t_learner": TLearner("lr", {"C": 1.0}).fit(X, T, Y)}


@pytest.fixture(scope="session")
def artifact_dir(tmp_path_factory, trained):
    d = tmp_path_factory.mktemp("artifacts")
    (d / "models").mkdir()
    for k, m in trained.items():
        joblib.dump(m, d / "models" / f"{k}.joblib")
    meta = {
        "model_version": "test-t-lr-0", "feature_schema_version": "test-v1", "features": FEATURES,
        "dataset": {"name": "SYNTHETIC_TEST", "version": None, "source_url": None, "mock": True},
        "treatment": {"treatment_id": "T1", "treatment_code": "1", "control_code": "0", "label": "test",
                      "verified": False},
        "outcome": "conversion", "default_variant": "t_learner", "max_batch_size": 1000,
    }
    (d / "model_meta.json").write_text(json.dumps(meta), encoding="utf-8")
    return d


@pytest.fixture()
def client(artifact_dir, monkeypatch):
    from fastapi.testclient import TestClient
    from app import settings
    monkeypatch.setattr(settings, "ARTIFACT_DIR", artifact_dir)
    monkeypatch.setattr(settings, "EVALUATION_REPORT_PATH", artifact_dir / "evaluation_report.json")
    from app.main import app
    with TestClient(app) as c:
        yield c
