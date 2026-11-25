"""Tạo JSON EvaluationReport đúng schema trong contracts/openapi-model.yaml."""
from __future__ import annotations

import json
import math
from datetime import datetime, timezone
from pathlib import Path

import yaml

from .config import PROJECT_ROOT

CONTRACT = PROJECT_ROOT / "contracts" / "openapi-model.yaml"

QUALITY_LABELS = {
    "Q1": "Ngẫu nhiên hóa hợp lệ (cân bằng T/C)",
    "Q2": "Can thiệp có tác động trung bình (ATE)",
    "Q3": "Response model học được tín hiệu",
    "Q4": "Uplift xếp hạng đúng hướng (calibration theo decile)",
    "Q5": "AUUC Uplift > AUUC Random",
    "Q6": "Giả thuyết chính: Δ Incremental@20% (Uplift − Response) > 0",
    "Q7": "Ổn định qua 5 lần chia lại train/validation",
}

LIMITATIONS_BASE = [
    "Feature ẩn danh nên không diễn giải được ý nghĩa nghiệp vụ của từng biến.",
    "Không có dữ liệu chi phí nên không tính ROI hay lợi nhuận ròng.",
    "Kết quả là đánh giá offline trên dữ liệu thử nghiệm; chỉ có giá trị trong bối cảnh dataset.",
    "Treatment là việc được chỉ định can thiệp, nên hiệu ứng đo được là ITT.",
]


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def clean(obj):
    """Đổi NaN/Inf thành None và numpy scalar thành kiểu Python để JSON hợp lệ."""
    if isinstance(obj, dict):
        return {k: clean(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple)):
        return [clean(v) for v in obj]
    if hasattr(obj, "item") and not isinstance(obj, (str, bytes)):
        obj = obj.item()
    if isinstance(obj, float) and not math.isfinite(obj):
        return None
    return obj


def dataset_block(meta: dict) -> dict:
    d = meta["dataset"]
    return {"name": d["name"], "version": d.get("version"), "source_url": d.get("source_url")}


def treatment_block(meta: dict) -> dict:
    t = meta["treatment"]
    return {k: t[k] for k in ("treatment_id", "treatment_code", "control_code", "label", "verified")}


def pending_report(meta: dict | None, mock: bool = False) -> dict:
    """Report trạng thái pending (chưa có kết quả đánh giá thật)."""
    return {
        "evaluation_status": "pending",
        "mock": bool(meta["dataset"]["mock"]) if meta else mock,
        "generated_at": None,
        "model_version": meta.get("model_version") if meta else None,
        "dataset": dataset_block(meta) if meta else {"name": "UNKNOWN", "version": None, "source_url": None},
        "treatment": treatment_block(meta) if meta else None,
        "outcome": meta.get("outcome") if meta else None,
        "evaluation_split": None,
        "model_frozen_before_test": False,
        "test_evaluated": False,
        "n_evaluated": None,
        "n_test": None,
        "k_grid_pct": [],
        "k_primary_pct": None,
        "estimator": {"name": None, "description": None},
        "ci_method": {"name": None, "n_bootstrap": None, "unit": None},
        "propensity": {"type": "unknown", "value": None, "verified": False, "source": None,
                       "notes": "Chưa đánh giá trên tập test."},
        "results": [],
        "auuc": [],
        "qini_curves": [],
        "diagnostics": None,
        "conclusion": {"level": "none", "supports_uplift_over_baselines": None,
                       "text": "Chưa có kết quả đánh giá.", "limitations": []},
        "error_message": None,
    }


def decide_conclusion(q6_passed: bool | None, delta_rand_lower: float | None, q7_passed: bool | None,
                      delta_resp_point: float | None) -> tuple[str, bool | None]:
    if delta_resp_point is not None and delta_resp_point <= 0:
        return "no_improvement", False
    if q6_passed and q7_passed and delta_rand_lower is not None and delta_rand_lower > 0:
        return "evidence", True
    return "insufficient", None


# ----------------------------------------------------------------- kiểm tra schema
def validate_report(report: dict) -> list[str]:
    """Kiểm tra report theo schema EvaluationReport. Trả danh sách lỗi (rỗng = hợp lệ)."""
    try:
        from jsonschema import Draft202012Validator
        from referencing import Registry, Resource
        from referencing.jsonschema import DRAFT202012
    except ImportError:
        return []
    doc = yaml.safe_load(CONTRACT.read_text(encoding="utf-8"))
    uri = "urn:contract:openapi-model.yaml"
    reg = Registry().with_resource(uri, Resource.from_contents(doc, default_specification=DRAFT202012))
    v = Draft202012Validator({"$ref": f"{uri}#/components/schemas/EvaluationReport"}, registry=reg)
    return [f"{'/'.join(map(str, e.absolute_path)) or '<root>'}: {e.message}" for e in v.iter_errors(report)]


def write_report(report: dict, path: Path) -> None:
    report = clean(report)
    errors = validate_report(report)
    if errors:
        raise ValueError("Report không đúng schema:\n  " + "\n  ".join(errors[:10]))
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(report, ensure_ascii=False, indent=2, allow_nan=False), encoding="utf-8")
