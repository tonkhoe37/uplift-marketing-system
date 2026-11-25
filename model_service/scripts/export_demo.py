#!/usr/bin/env python3
"""Bước 6 — Xuất artifacts/demo_candidates.csv cho demo trên web app.

    python scripts/export_demo.py [--config config.yaml] [--n 2000]

2.000 khách lấy ngẫu nhiên từ tập test; chỉ gồm customer_id, eligible và các cột feature
(KHÔNG có treatment / outcome). Khoảng 5% dòng có eligible = false. Ô thiếu để trống.
"""
from __future__ import annotations

import numpy as np

from _common import get_config, log, parser
from uplift.data import load_split


def main(argv=None):
    ap = parser(__doc__)
    ap.add_argument("--n", type=int, default=2000)
    ap.add_argument("--ineligible-frac", type=float, default=0.05)
    args = ap.parse_args(argv)
    cfg = get_config(args)
    seed = cfg["split"]["seed"]
    test = load_split(cfg, "test")
    sample = test.sample(n=min(args.n, len(test)), random_state=seed).reset_index(drop=True)
    rng = np.random.default_rng(seed)
    out = sample[cfg.features].copy()
    out.insert(0, "eligible", np.where(rng.random(len(out)) < args.ineligible_frac, "false", "true"))
    out.insert(0, "customer_id", [f"KH{i:06d}" for i in range(1, len(out) + 1)])
    path = cfg.artifacts_dir / "demo_candidates.csv"
    out.to_csv(path, index=False, na_rep="")
    log(f"Đã ghi {len(out):,} khách ({(out['eligible'] == 'false').sum()} không đủ điều kiện) -> {path}")


if __name__ == "__main__":
    main()
