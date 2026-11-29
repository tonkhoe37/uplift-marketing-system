"""Nạp artifact một lần khi khởi động và chấm điểm. Dùng chung code với pipeline offline (package uplift)."""
from __future__ import annotations

import json
import logging
import sys

import joblib
import numpy as np

from . import settings

if str(settings.ROOT) not in sys.path:
    sys.path.insert(0, str(settings.ROOT))

from uplift.features import records_to_matrix  # noqa: E402
from uplift.models import random_scores  # noqa: E402

log = logging.getLogger("uplift.scoring")

SCORE_TYPES = {"random": "random_priority", "response": "conversion_probability",
               "uplift": "uplift_probability_delta"}


class Registry:
    def __init__(self):
        self.ready = False
        self.meta: dict | None = None
        self.models: dict = {}
        self.load_error: str | None = None

    # ------------------------------------------------------------ nạp artifact
    def load(self) -> None:
        art = settings.ARTIFACT_DIR
        try:
            self.meta = json.loads((art / "model_meta.json").read_text(encoding="utf-8"))
            self.models = {k: joblib.load(art / "models" / f"{k}.joblib")
                           for k in ("response", "s_learner", "t_learner")}
            self.ready = True
            self.load_error = None
            log.info("Đã nạp model %s", self.meta["model_version"])
        except Exception as e:  # noqa: BLE001
            self.ready = False
            self.load_error = str(e)
            log.warning("Chưa nạp được artifact (%s). Service chạy với ready=false.", e)
            if self.meta is None:
                self.meta = self._fallback_meta()

    def _fallback_meta(self) -> dict:
        """Khi chưa có artifact: lấy thông tin từ config để /v1/info vẫn trả đúng định dạng."""
        import yaml
        try:
            cfg = yaml.safe_load(settings.CONFIG_PATH.read_text(encoding="utf-8"))
        except Exception:  # noqa: BLE001
            cfg = {"dataset": {"name": "UNKNOWN", "mock": True}, "columns": {"features": ["f0"]},
                   "treatment": {"treatment_id": "T1", "treatment_code": "1", "control_code": "0",
                                 "label": "unknown", "verified": False},
                   "columns_outcome": "conversion", "service": {"feature_schema_version": "unknown",
                                                                  "max_batch_size": 1000}}
        t = cfg["treatment"]
        return {
            "model_version": "not-loaded",
            "feature_schema_version": cfg["service"]["feature_schema_version"],
            "features": cfg["columns"]["features"],
            "feature_descriptions": cfg["columns"].get("feature_descriptions") or {},
            "dataset": {"name": cfg["dataset"]["name"], "version": cfg["dataset"].get("version"),
                        "source_url": cfg["dataset"].get("source_url"), "mock": bool(cfg["dataset"].get("mock"))},
            "treatment": {k: t[k] for k in ("treatment_id", "treatment_code", "control_code", "label", "verified")},
            "outcome": cfg.get("columns", {}).get("outcome", "conversion"),
            "default_variant": "t_learner",
            "max_batch_size": cfg["service"].get("max_batch_size", 1000),
        }

    # ------------------------------------------------------------ thông tin
    @property
    def features(self) -> list[str]:
        return list(self.meta["features"])

    @property
    def max_batch(self) -> int:
        return int(min(1000, self.meta.get("max_batch_size", 1000)))

    def info(self) -> dict:
        m = self.meta
        descs = m.get("feature_descriptions") or {}
        return {
            "service": settings.SERVICE_NAME,
            "mock": bool(m["dataset"]["mock"]),
            "ready": self.ready,
            "model_version": m["model_version"],
            "feature_schema_version": m["feature_schema_version"],
            "dataset": {"name": m["dataset"]["name"], "version": m["dataset"].get("version"),
                        "source_url": m["dataset"].get("source_url")},
            "treatment": m["treatment"],
            "outcome": m["outcome"],
            "methods": [
                {"method": "random", "variants": [], "default_variant": None,
                 "score_type": "random_priority", "score_range": [0, 1]},
                {"method": "response", "variants": [], "default_variant": None,
                 "score_type": "conversion_probability", "score_range": [0, 1]},
                {"method": "uplift", "variants": ["s_learner", "t_learner"],
                 "default_variant": m["default_variant"], "score_type": "uplift_probability_delta",
                 "score_range": [-1, 1]},
            ],
            "features": [{"name": f, "type": "number", "required": True,
                          "description": descs.get(f, f)} for f in self.features],
            "max_batch_size": self.max_batch,
        }

    # ------------------------------------------------------------ chấm điểm
    def predict(self, method: str, variant: str | None, seed: int, customers: list[dict]) -> list[dict]:
        ids = [c["customer_id"] for c in customers]
        if method == "random":
            s = random_scores(ids, seed)
            return [{"customer_id": i, "score": float(v), "p_treated": None, "p_control": None}
                    for i, v in zip(ids, s)]
        X = records_to_matrix([c["features"] for c in customers], self.features)
        key = "response" if method == "response" else variant
        score, p1, p0 = self.models[key].predict(X)
        if not np.all(np.isfinite(score)):
            raise RuntimeError("Model produced non-finite scores")
        out = []
        for idx, cid in enumerate(ids):
            out.append({"customer_id": cid, "score": float(score[idx]),
                        "p_treated": None if p1 is None else float(p1[idx]),
                        "p_control": None if p0 is None else float(p0[idx])})
        return out


registry = Registry()
