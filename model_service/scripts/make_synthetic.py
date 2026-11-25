#!/usr/bin/env python3
"""Sinh dữ liệu GIẢ có cấu trúc giống Criteo để chạy thử toàn bộ luồng.

    python scripts/make_synthetic.py --n 400000

Cột: f0..f11 (float), treatment (≈85% = 1), exposure, visit, conversion.
Có hiệu ứng dị biệt: một nhóm khách tăng mạnh khả năng mua khi được can thiệp, một nhóm gần như
không đổi (đằng nào cũng mua hoặc không bao giờ mua). KHÔNG dùng cho báo cáo.
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from _common import ROOT, log, parser


def main(argv=None):
    ap = parser(__doc__)
    ap.add_argument("--n", type=int, default=400_000)
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--out", default="data/synthetic/criteo_like.parquet")
    args = ap.parse_args(argv)

    rng = np.random.default_rng(args.seed)
    n = args.n
    X = rng.normal(size=(n, 12)).astype(np.float32)
    T = (rng.random(n) < 0.85).astype(np.int8)
    base = -4.2 + 0.9 * X[:, 0] + 0.5 * X[:, 1] - 0.4 * X[:, 2]        # khả năng mua sẵn có
    effect = np.clip(0.9 * X[:, 3] - 0.6 * X[:, 4] + 0.4 * X[:, 5] * X[:, 6], -0.5, 2.5)  # tác động can thiệp
    logit_conv = base + T * effect
    conv = (rng.random(n) < 1 / (1 + np.exp(-logit_conv))).astype(np.int8)
    visit = ((rng.random(n) < 1 / (1 + np.exp(-(logit_conv + 2.5)))) | (conv == 1)).astype(np.int8)
    exposure = (T * (rng.random(n) < 0.04)).astype(np.int8)
    df = pd.DataFrame(X, columns=[f"f{i}" for i in range(12)])
    df["treatment"], df["exposure"], df["visit"], df["conversion"] = T, exposure, visit, conv
    out = ROOT / args.out
    out.parent.mkdir(parents=True, exist_ok=True)
    df.to_parquet(out, index=False)
    log(f"DỮ LIỆU GIẢ: {n:,} dòng -> {out}  (tỷ lệ treatment {T.mean():.3f}, conversion {conv.mean():.4f})")


if __name__ == "__main__":
    main()
