"""Paired bootstrap cho Incremental@K và chênh lệch Δ giữa các chính sách.

Dùng Poisson bootstrap (trọng số w_i ~ Poisson(1) cho mỗi dòng), xấp xỉ resample có hoàn lại
và chạy được trên hàng triệu dòng. Trong MỖI lần lặp, mọi chính sách được tính trên CÙNG
một bộ trọng số, nên Δ được lấy CI trực tiếp (không lấy hai CI riêng rồi trừ nhau).

Thứ tự xếp hạng của mỗi chính sách không phụ thuộc mẫu resample (score cố định), nên chỉ cần
sắp xếp một lần rồi dùng tổng cộng dồn có trọng số.
"""
from __future__ import annotations

import numpy as np

from .metrics import k_from_pct


def _inc_weighted(cw: np.ndarray, cu: np.ndarray, uo: np.ndarray, k: int) -> float:
    """Incremental khi lấy đúng k 'đơn vị' đầu tiên theo thứ tự (có trọng số)."""
    if len(cw) == 0:
        return 0.0
    if cw[-1] <= k:          # không đủ k khách (vd Uplift ít người score > 0) -> lấy hết
        return float(cu[-1])
    i = int(np.searchsorted(cw, k, side="left"))
    over = cw[i] - k         # phần trọng số vượt quá k ở vị trí i
    return float(cu[i] - over * uo[i])


def paired_bootstrap(u: np.ndarray, orders: dict[str, np.ndarray | None], pcts: list[float],
                     n_boot: int, seed: int) -> dict[str, np.ndarray]:
    """orders: {tên: mảng chỉ số đã xếp hạng (đã lọc score>0 nếu cần) | None nếu là Random kỳ vọng}.
    Trả {tên: mảng (n_boot, len(pcts))} giá trị Incremental của từng lần lặp."""
    rng = np.random.default_rng(seed)
    n = len(u)
    out = {name: np.empty((n_boot, len(pcts))) for name in orders}
    u_ord = {name: (u[o] if o is not None else None) for name, o in orders.items()}
    for b in range(n_boot):
        w = rng.poisson(1.0, size=n).astype(np.float64)
        nb = int(w.sum())
        ks = [k_from_pct(nb, p) for p in pcts]
        total_wu = None
        for name, o in orders.items():
            if o is None:
                if total_wu is None:
                    total_wu = float((w * u).sum())
                out[name][b] = [k / nb * total_wu for k in ks]
                continue
            wo = w[o]
            uo = u_ord[name]
            cw = np.cumsum(wo)
            cu = np.cumsum(wo * uo)
            out[name][b] = [_inc_weighted(cw, cu, uo, k) for k in ks]
    return out


def ci95(samples: np.ndarray, point: float) -> tuple[float, float]:
    """CI 95% theo phân vị. Nếu giá trị điểm rơi ra ngoài (hiếm), nới CI cho chứa giá trị điểm
    (thận trọng: chỉ làm CI rộng hơn, không bao giờ hẹp hơn)."""
    lo, hi = np.percentile(samples, [2.5, 97.5])
    return float(min(lo, point)), float(max(hi, point))
