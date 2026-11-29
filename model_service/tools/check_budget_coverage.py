#!/usr/bin/env python3
"""Kiểm chứng đường ngân sách trên dữ liệu GIẢ biết trước đáp án (uplift thật của từng khách).

    python tools/check_budget_coverage.py [--reps 300]

Mỗi lần lặp: sinh một thí nghiệm ngẫu nhiên mới, xếp khách theo một mô hình "khá tốt", ước lượng
khách mua tăng thêm và lợi nhuận tại nhiều mức K, so với giá trị THẬT tính từ uplift thật.
In ra: sai lệch trung bình (≈ 0 nếu không thiên lệch) và tỷ lệ CI 95% chứa giá trị thật (≈ 95%).
Kết quả dán vào báo cáo làm bằng chứng phương pháp đúng.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from uplift import budget as B  # noqa: E402
from uplift import metrics as M  # noqa: E402


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--reps", type=int, default=300)
    ap.add_argument("--n", type=int, default=5000)
    ap.add_argument("--boot", type=int, default=300)
    args = ap.parse_args()
    grid = [0, 10, 20, 30, 50]
    m, c, d = 300.0, 10.0, 20.0                        # tham số giả định để kiểm tra lợi nhuận
    errs = {x: [] for x in grid[1:]}
    hit_inc = {x: 0 for x in grid[1:]}
    hit_pro = {x: 0 for x in grid[1:]}
    for r in range(args.reps):
        rng = np.random.default_rng(1000 + r)
        n = args.n
        x = rng.random(n)
        tau = 0.15 * x - 0.03
        p0 = 0.35 + 0.35 * rng.random(n)                # tỷ lệ mua nền cao như X5
        T = (rng.random(n) < 0.5).astype(np.int8)
        Y = (rng.random(n) < p0 + T * tau).astype(np.int8)
        score = tau + rng.normal(0, 0.03, n)
        o = M.rank_order(score, np.arange(n))
        o = o[score[o] > 0]
        cur = B.budget_curves(T, Y, 0.5, {"uplift": o}, grid, args.boot, r)["uplift"]
        for j, g in enumerate(grid):
            if g == 0:
                continue
            k = int(cur["n_offers"][j])
            sel = o[:k]
            ti, tp = tau[sel].sum(), (p0[sel] + tau[sel]).sum()
            sdi = np.sqrt(cur["var_incremental"][j])
            errs[g].append(cur["incremental"][j] - ti)
            hit_inc[g] += abs(cur["incremental"][j] - ti) <= 1.96 * sdi
            pro = m * cur["incremental"][j] - c * k - d * cur["treated_purchases"][j]
            tpro = m * ti - c * k - d * tp
            sdp = np.sqrt(m**2 * cur["var_incremental"][j] + d**2 * cur["var_treated_purchases"][j]
                          - 2 * m * d * cur["cov_incremental_purchases"][j] + c**2 * cur["var_offers"][j]
                          - 2*m*c*cur["cov_incremental_offers"][j] + 2*c*d*cur["cov_purchases_offers"][j])
            hit_pro[g] += abs(pro - tpro) <= 1.96 * sdp
    print(f"{args.reps} lần lặp, {args.n} khách mỗi lần, bootstrap {args.boot}")
    print("| K | Sai lệch TB khách mua tăng thêm (± SE) | CI 95% chứa giá trị thật: khách mua | lợi nhuận |")
    print("|---|---|---|---|")
    for g in grid[1:]:
        e = np.array(errs[g])
        print(f"| {g}% | {e.mean():+.2f} (± {e.std(ddof=1) / np.sqrt(len(e)):.2f}) | "
              f"{100 * hit_inc[g] / args.reps:.1f}% | {100 * hit_pro[g] / args.reps:.1f}% |")


if __name__ == "__main__":
    main()
