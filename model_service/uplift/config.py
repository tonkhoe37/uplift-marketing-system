"""Đọc và kiểm tra file cấu hình (config.yaml / config.synthetic.yaml)."""
from __future__ import annotations

import hashlib
from dataclasses import dataclass
from pathlib import Path
from typing import Any

import yaml

PROJECT_ROOT = Path(__file__).resolve().parent.parent


@dataclass
class Config:
    raw: dict
    path: Path

    # ---- truy cập nhanh
    def __getitem__(self, key: str) -> Any:
        return self.raw[key]

    @property
    def features(self) -> list[str]:
        return list(self.raw["columns"]["features"])

    @property
    def feature_descriptions(self) -> dict[str, str]:
        return dict(self.raw["columns"].get("feature_descriptions") or {})

    @property
    def treatment_col(self) -> str:
        return self.raw["columns"]["treatment"]

    @property
    def outcome_col(self) -> str:
        return self.raw["columns"]["outcome"]

    @property
    def secondary_outcome_col(self) -> str | None:
        return self.raw["columns"].get("secondary_outcome")

    @property
    def mock(self) -> bool:
        return bool(self.raw["dataset"]["mock"])

    def resolve(self, rel: str) -> Path:
        p = Path(rel)
        return p if p.is_absolute() else PROJECT_ROOT / p

    @property
    def data_path(self) -> Path:
        return self.resolve(self.raw["dataset"]["path"])

    @property
    def processed_dir(self) -> Path:
        return self.resolve(self.raw["paths"]["processed_dir"])

    @property
    def artifacts_dir(self) -> Path:
        return self.resolve(self.raw["paths"]["artifacts_dir"])

    @property
    def research_dir(self) -> Path:
        return self.resolve(self.raw["paths"]["research_dir"])

    @property
    def protocol_path(self) -> Path:
        return self.resolve(self.raw["paths"]["protocol"])

    def sha256(self) -> str:
        return hashlib.sha256(self.path.read_bytes()).hexdigest()


def load_config(path: str | Path = "config.yaml") -> Config:
    p = Path(path)
    if not p.is_absolute():
        p = (Path.cwd() / p) if (Path.cwd() / p).exists() else PROJECT_ROOT / p
    raw = yaml.safe_load(p.read_text(encoding="utf-8"))
    cfg = Config(raw=raw, path=p)
    _validate(cfg)
    return cfg


def _validate(cfg: Config) -> None:
    feats = cfg.features
    if not feats or len(set(feats)) != len(feats):
        raise ValueError("columns.features phải là danh sách tên cột không rỗng và không trùng")
    bad = set(feats) & set(cfg.raw["columns"].get("never_features", []))
    if bad:
        raise ValueError(f"Các cột sau không được dùng làm feature: {sorted(bad)}")
    ev = cfg.raw["evaluation"]
    if ev["k_primary_pct"] not in ev["k_grid_pct"]:
        raise ValueError("evaluation.k_primary_pct phải nằm trong k_grid_pct")
    if not 0 < cfg.raw["split"]["test_frac"] < 1 or not 0 < cfg.raw["split"]["val_frac"] < 1:
        raise ValueError("split.test_frac và split.val_frac phải nằm trong (0, 1)")
