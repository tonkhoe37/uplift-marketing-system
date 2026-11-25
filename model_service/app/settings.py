"""Cấu hình Model Service, đọc từ biến môi trường."""
from __future__ import annotations

import os
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent


def _path(env: str, default: str) -> Path:
    p = Path(os.environ.get(env, default))
    return p if p.is_absolute() else ROOT / p


ARTIFACT_DIR = _path("MODEL_ARTIFACT_DIR", "artifacts")
EVALUATION_REPORT_PATH = _path("EVALUATION_REPORT_PATH", str(ARTIFACT_DIR / "evaluation_report.json"))
CONFIG_PATH = _path("MODEL_CONFIG", "config.yaml")     # chỉ dùng khi chưa có artifact (để /v1/info vẫn trả được)
SERVICE_NAME = "uplift-model-service"
