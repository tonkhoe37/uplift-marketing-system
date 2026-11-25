"""Tiền xử lý feature. Dùng chung cho pipeline offline và Model Service.

- Imputer (median, có thêm cột chỉ báo thiếu) và StandardScaler (cho mô hình tuyến tính).
- Chỉ fit trên train; lưu cùng mô hình trong artifact.
"""
from __future__ import annotations

import numpy as np
from sklearn.impute import SimpleImputer
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler


def make_preprocessor(base: str) -> Pipeline:
    steps = [("impute", SimpleImputer(strategy="median", add_indicator=True, keep_empty_features=True))]
    if base == "lr":
        steps.append(("scale", StandardScaler()))
    return Pipeline(steps)


def records_to_matrix(records: list[dict], features: list[str]) -> np.ndarray:
    """Chuyển [{feature: số | None}] thành ma trận float32; None hoặc thiếu key -> NaN."""
    X = np.full((len(records), len(features)), np.nan, dtype=np.float32)
    for i, rec in enumerate(records):
        for j, f in enumerate(features):
            v = rec.get(f)
            if v is not None:
                X[i, j] = float(v)
    return X
