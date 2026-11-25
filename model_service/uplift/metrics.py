"""Các hàm tính chỉ số đánh giá (thuần numpy, không đọc file).

Ký hiệu: T ∈ {0,1}, Y ∈ {0,1}, e = P(T=1) (propensity, hằng số vì dữ liệu RCT).
Đóng góp IPW của mỗi khách:  u_i = T_i·Y_i/e − (1−T_i)·Y_i/(1−e).
Tổng u trên một nhóm khách = ước lượng số chuyển đổi TĂNG THÊM nếu can thiệp cho nhóm đó.
"""
from __future__ import annotations

import math

import numpy as np
import pandas as pd
from sklearn.metrics import roc_auc_score

Z95 = 1.959963984540054


def ipw_contrib(T: np.ndarray, Y: np.ndarray, e: float) -> np.ndarray:
    T = T.astype(np.float64)
    Y = Y.astype(np.float64)
    return T * Y / e - (1.0 - T) * Y / (1.0 - e)


def k_from_pct(n: int, pct: float) -> int:
    """k = max(1, ceil(n·pct/100)), tính chính xác bằng số nguyên khi pct nguyên."""
    if float(pct).is_integer():
        return max(1, -(-int(n) * int(pct) // 100))
    return max(1, math.ceil(n * pct / 100))


def rank_order(score: np.ndarray, tie: np.ndarray) -> np.ndarray:
    """Chỉ số các dòng xếp theo score giảm dần, hòa điểm thì theo tie (row_id) tăng dần."""
    return np.lexsort((tie, -score))


def incremental_at_k(score: np.ndarray, u: np.ndarray, k: int, positive_only: bool,
                     order: np.ndarray | None = None, tie: np.ndarray | None = None) -> tuple[float, int]:
    """Chọn tối đa k khách theo score; positive_only=True (Uplift) chỉ chọn score > 0.
    Trả (Incremental@K, selected_count)."""
    if order is None:
        order = rank_order(score, tie if tie is not None else np.arange(len(score)))
    if positive_only:
        order = order[score[order] > 0]
    sel = order[:k]
    return float(u[sel].sum()), int(len(sel))


def random_expected(u: np.ndarray, k: int) -> float:
    """Kỳ vọng Incremental@K của chính sách chọn ngẫu nhiên k khách."""
    return float(k / len(u) * u.sum())


def qini_curve(score: np.ndarray, u: np.ndarray, x_pcts: list[float],
               order: np.ndarray | None = None, tie: np.ndarray | None = None) -> list[float]:
    """Đường cộng dồn (không trừ baseline): y(x) = Σ u của top x% theo score (xếp toàn bộ tập)."""
    if order is None:
        order = rank_order(score, tie if tie is not None else np.arange(len(score)))
    cum = np.cumsum(u[order])
    n = len(u)
    return [0.0 if x == 0 else float(cum[k_from_pct(n, x) - 1]) for x in x_pcts]


def random_qini_curve(u: np.ndarray, x_pcts: list[float]) -> list[float]:
    n = len(u)
    return [0.0 if x == 0 else random_expected(u, k_from_pct(n, x)) for x in x_pcts]


def auuc(x_pcts: list[float], y: list[float]) -> float:
    """Diện tích hình thang dưới đường Qini, trục x chuẩn hóa về [0, 1]."""
    x = np.asarray(x_pcts, dtype=np.float64) / 100.0
    yy = np.asarray(y, dtype=np.float64)
    return float(np.sum((x[1:] - x[:-1]) * (yy[1:] + yy[:-1]) / 2.0))


def diff_in_means_ci(T: np.ndarray, Y: np.ndarray) -> tuple[float, float, float]:
    """mean(Y|T=1) − mean(Y|T=0) và CI 95% theo xấp xỉ chuẩn."""
    y1, y0 = Y[T == 1].astype(np.float64), Y[T == 0].astype(np.float64)
    if len(y1) == 0 or len(y0) == 0:
        return float("nan"), float("nan"), float("nan")
    p1, p0 = y1.mean(), y0.mean()
    se = math.sqrt(p1 * (1 - p1) / len(y1) + p0 * (1 - p0) / len(y0))
    d = p1 - p0
    return float(d), float(d - Z95 * se), float(d + Z95 * se)


def calibration_bins(score: np.ndarray, T: np.ndarray, Y: np.ndarray, tie: np.ndarray,
                     n_bins: int = 10) -> list[dict]:
    """Chia theo score giảm dần thành n_bins nhóm bằng nhau (bin 1 = score cao nhất)."""
    order = rank_order(score, tie)
    out = []
    for b, idx in enumerate(np.array_split(order, n_bins), start=1):
        t, y = T[idx], Y[idx]
        d, lo, hi = diff_in_means_ci(t, y)
        out.append({"bin": b, "n_treated": int((t == 1).sum()), "n_control": int((t == 0).sum()),
                    "predicted_uplift_mean": float(score[idx].mean()),
                    "observed_uplift": d, "ci95_lower": lo, "ci95_upper": hi})
    return out


def spearman(a: list[float], b: list[float]) -> float:
    return float(pd.Series(a).corr(pd.Series(b), method="spearman"))


def smd_per_feature(X: np.ndarray, T: np.ndarray) -> np.ndarray:
    """Standardized mean difference: (mean_T − mean_C) / sqrt((var_T + var_C)/2), bỏ qua NaN."""
    X1, X0 = X[T == 1].astype(np.float64), X[T == 0].astype(np.float64)
    m1, m0 = np.nanmean(X1, axis=0), np.nanmean(X0, axis=0)
    v1, v0 = np.nanvar(X1, axis=0, ddof=1), np.nanvar(X0, axis=0, ddof=1)
    denom = np.sqrt((v1 + v0) / 2.0)
    with np.errstate(divide="ignore", invalid="ignore"):
        smd = np.where(denom > 0, (m1 - m0) / denom, 0.0)
    return smd


def auc(y: np.ndarray, p: np.ndarray) -> float | None:
    if len(np.unique(y)) < 2:
        return None
    return float(roc_auc_score(y, p))
