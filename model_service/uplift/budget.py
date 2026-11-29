"""Đường ngân sách và phân tích bổ sung — phần MỞ RỘNG, tính sau khi đã đánh giá test.

Không chọn lại mô hình, không đổi kết luận chính thức. Chỉ dùng các mô hình đã khóa và hai tập
validation / test để cung cấp số liệu cho trang "Tối ưu ngân sách".

Với mỗi chính sách (Random, Response, Uplift S/T) và mỗi mức tặng x% khách (x = 0..100):
    N(x)  = số suất ưu đãi phát ra (Uplift chỉ tặng khách có score > 0 nên N có thể dừng sớm)
    I(x)  = số khách mua TĂNG THÊM nhờ ưu đãi      = Σ_{được chọn} [T·Y/e − (1−T)·Y/(1−e)]   (IPW)
    P(x)  = số khách mua trong nhóm được chọn KHI được can thiệp = Σ_{được chọn} T·Y/e              (IPW)
Lợi nhuận ròng với tham số người dùng nhập (m = lợi nhuận đóng góp mỗi khách mua, c = chi phí gửi mỗi suất,
d = chi phí giảm giá bình quân giả định mỗi khách mua được can thiệp):
    Π(x) = m·I(x) − c·N(x) − d·P(x)
Π tuyến tính theo (I, N, P); lưu đầy đủ phương sai và hiệp phương sai bootstrap, kể cả
chênh lệch ghép cặp so với Response tại cùng K; khoảng tin cậy của Π tính ở frontend bằng xấp xỉ chuẩn.

Cơ sở: dữ liệu thí nghiệm ngẫu nhiên (mô hình kết quả tiềm năng), IPW không thiên lệch khi biết e,
paired Poisson bootstrap giống phần đánh giá chính.
"""
from __future__ import annotations

import numpy as np

from . import metrics as M


def _take(cw: np.ndarray, cv: np.ndarray, vo: np.ndarray, ks: np.ndarray) -> np.ndarray:
    """Giá trị cộng dồn (có trọng số) khi lấy đúng k 'đơn vị' đầu tiên, cho nhiều k cùng lúc."""
    out = np.zeros(len(ks))
    if len(cw) == 0:
        return out
    total_w = cw[-1]
    full = ks >= total_w
    out[full] = cv[-1]
    part = (~full) & (ks > 0)
    if part.any():
        i = np.searchsorted(cw, ks[part], side="left")
        over = cw[i] - ks[part]
        out[part] = cv[i] - over * vo[i]
    return out


def _ks(n_units: float, grid: list[float]) -> np.ndarray:
    return np.array([0 if x == 0 else M.k_from_pct(int(round(n_units)), x) for x in grid], dtype=np.float64)


def budget_curves(T: np.ndarray, Y: np.ndarray, e: float, orders: dict[str, np.ndarray | None],
                  grid: list[float], n_boot: int, seed: int, reference: str = "response") -> dict:
    """orders: {tên: chỉ số đã xếp hạng (Uplift đã lọc score > 0) | None cho Random (giá trị kỳ vọng)}.

    Trả {tên: {n_offers, incremental, treated_purchases, var_incremental, var_treated_purchases,
    cov_incremental_purchases, var_offers, cov_incremental_offers, cov_purchases_offers,
    [d_* cho chênh lệch với Response]}} — các mảng dài len(grid)."""
    T = T.astype(np.float64)
    Y = Y.astype(np.float64)
    n = len(T)
    if n == 0 or len(Y) != n or not 0 < e < 1 or n_boot < 2:
        raise ValueError("Budget curves require nonempty aligned data, 0 < propensity < 1, and at least two replicates")
    u = M.ipw_contrib(T, Y, e)
    pv = T * Y / e
    ks = _ks(n, grid)

    # ---- giá trị điểm
    point = {}
    for name, o in orders.items():
        if o is None:
            frac = ks / n
            point[name] = {"N": ks.copy(), "I": frac * u.sum(), "P": frac * pv.sum()}
        else:
            ones = np.ones(len(o))
            cw, cu, cp = np.cumsum(ones), np.cumsum(u[o]), np.cumsum(pv[o])
            point[name] = {"N": np.minimum(ks, len(o)), "I": _take(cw, cu, u[o], ks), "P": _take(cw, cp, pv[o], ks)}

    # ---- bootstrap ghép cặp (cùng trọng số cho mọi chính sách)
    rng = np.random.default_rng(seed)
    G = len(grid)
    sam = {name: (np.empty((n_boot, G)), np.empty((n_boot, G)), np.empty((n_boot, G))) for name in orders}
    for b in range(n_boot):
        w = rng.poisson(1.0, size=n).astype(np.float64)
        nb = w.sum()
        kb = _ks(nb, grid) if nb else np.zeros(G)
        tot_u = tot_p = None
        for name, o in orders.items():
            if o is None:
                if tot_u is None:
                    tot_u, tot_p = float((w * u).sum()), float((w * pv).sum())
                sam[name][0][b] = kb / nb * tot_u if nb else 0
                sam[name][1][b] = kb / nb * tot_p if nb else 0
                sam[name][2][b] = kb
                continue
            wo = w[o]
            cw = np.cumsum(wo)
            sam[name][0][b] = _take(cw, np.cumsum(wo * u[o]), u[o], kb)
            sam[name][1][b] = _take(cw, np.cumsum(wo * pv[o]), pv[o], kb)
            sam[name][2][b] = np.minimum(kb, wo.sum())

    def var_cov(a: np.ndarray, c: np.ndarray) -> tuple[list, list, list]:
        return (a.var(axis=0, ddof=1).tolist(), c.var(axis=0, ddof=1).tolist(),
                (((a - a.mean(0)) * (c - c.mean(0))).sum(0) / (len(a) - 1)).tolist())

    out = {}
    ref = sam.get(reference)
    for name in orders:
        si, sp, sn = sam[name]
        vi, vp, cv = var_cov(si, sp)
        _, vn, cin = var_cov(si, sn)
        _, _, cnp = var_cov(sp, sn)
        row = {"n_offers": point[name]["N"].tolist(), "incremental": point[name]["I"].tolist(),
               "treated_purchases": point[name]["P"].tolist(),
               "var_incremental": vi, "var_treated_purchases": vp, "cov_incremental_purchases": cv,
               "var_offers": vn, "cov_incremental_offers": cin, "cov_purchases_offers": cnp}
        if ref is not None and name != reference:
            di, dp, dn = si - ref[0], sp - ref[1], sn - ref[2]
            dvi, dvp, dcv = var_cov(di, dp)
            _, dvn, dcin = var_cov(di, dn)
            _, _, dcnp = var_cov(dp, dn)
            row.update({"d_var_incremental": dvi, "d_var_treated_purchases": dvp, "d_cov": dcv,
                        "d_var_offers": dvn, "d_cov_incremental_offers": dcin, "d_cov_purchases_offers": dcnp})
        out[name] = row
    return out


def hajek_rows(T: np.ndarray, Y: np.ndarray, orders: dict[str, np.ndarray], n: int, pcts: list[float],
               n_boot: int, seed: int, reference: str = "response") -> dict:
    """Phân tích bổ sung: Incremental@K ước lượng bằng chênh lệch tỷ lệ mua trong nhóm được chọn
    (Hajek / difference-in-means): n_S · (ȳ_T − ȳ_C). Ít nhiễu hơn IPW khi tỷ lệ mua cao.
    Trả {tên: [(giá trị, lo, hi, Δ, Δlo, Δhi) theo pcts]}."""
    T = T.astype(np.float64)
    Y = Y.astype(np.float64)

    def est(w: np.ndarray, o: np.ndarray, k: float) -> float:
        wo = w[o]
        cw = np.cumsum(wo)
        if k <= 0 or not len(cw) or cw[-1] == 0:
            return 0.0
        i = int(np.searchsorted(cw, k, side="left") + 1) if k < cw[-1] else len(o)
        ww, t, y = wo[:i].copy(), T[o][:i], Y[o][:i]
        # Cắt đúng k đơn vị, không lấy dư bản sao ở ranh giới bootstrap.
        ww[-1] -= max(0.0, cw[i - 1] - k)
        wt, wc = (ww * t).sum(), (ww * (1 - t)).sum()
        if wt == 0 or wc == 0:
            return float("nan")
        return float(ww.sum() * ((ww * t * y).sum() / wt - (ww * (1 - t) * y).sum() / wc))

    ones = np.ones(n)
    point = {name: [est(ones, o, (M.k_from_pct(n, p) if n and p > 0 else 0)) for p in pcts] for name, o in orders.items()}
    rng = np.random.default_rng(seed)
    sam = {name: np.empty((n_boot, len(pcts))) for name in orders}
    for b in range(n_boot):
        w = rng.poisson(1.0, size=n).astype(np.float64)
        nb = int(round(w.sum()))
        for name, o in orders.items():
            sam[name][b] = [est(w, o, (M.k_from_pct(nb, p) if nb and p > 0 else 0)) for p in pcts]
    out = {}
    for name in orders:
        rows = []
        for j in range(len(pcts)):
            v = point[name][j]
            samples = sam[name][:, j]
            lo, hi = np.nanpercentile(samples, [2.5, 97.5]) if np.isfinite(samples).any() and np.isfinite(v) else (np.nan, np.nan)
            if name != reference:
                dv = v - point[reference][j]
                d = sam[name][:, j] - sam[reference][:, j]
                dlo, dhi = np.nanpercentile(d, [2.5, 97.5]) if np.isfinite(d).any() and np.isfinite(dv) else (np.nan, np.nan)
                rows.append((v, float(lo), float(hi), dv, float(dlo), float(dhi)))
            else:
                rows.append((v, float(lo), float(hi), None, None, None))
        out[name] = rows
    return out
