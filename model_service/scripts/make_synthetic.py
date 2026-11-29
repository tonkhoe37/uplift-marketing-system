#!/usr/bin/env python3
"""Sinh dữ liệu GIẢ có đúng cấu trúc 3 file X5 (uplift_train, clients, purchases) để chạy thử toàn bộ luồng.

    python scripts/make_synthetic.py [--n 30000] [--out data/synthetic]

Hiệu ứng cài sẵn (để kiểm tra pipeline có tìm ra không): ưu đãi giúp nhiều nhất cho khách
"đang nguội" (lâu chưa mua) nhưng trước đó mua khá thường xuyên; khách mua rất đều gần như không đổi.
Chỉ dùng để thử code, KHÔNG dùng cho báo cáo.
"""
from __future__ import annotations

import argparse
import gzip
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent
START, END = pd.Timestamp("2018-11-21"), pd.Timestamp("2019-03-18 23:59:59")


def sigmoid(x):
    return 1 / (1 + np.exp(-x))


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--n", type=int, default=30_000, help="Số khách trong clients (một nửa có nhãn)")
    ap.add_argument("--out", default="data/synthetic")
    ap.add_argument("--seed", type=int, default=7)
    args = ap.parse_args(argv)
    rng = np.random.default_rng(args.seed)
    out = ROOT / args.out
    out.mkdir(parents=True, exist_ok=True)
    n = args.n
    ids = np.array([f"{x:010x}" for x in rng.choice(16 ** 10, size=n, replace=False)])

    # ---- clients
    age = rng.normal(46, 13, n).round()
    bad_age = rng.random(n) < 0.01                       # X5 thật có tuổi lỗi nhập (âm, 1901...)
    age[bad_age] = rng.choice([-999, 1901, 200], size=bad_age.sum())
    issue = START - pd.to_timedelta(rng.integers(0, 900, n), unit="D")
    redeem_delay = rng.exponential(120, n)
    redeem = issue + pd.to_timedelta(redeem_delay, unit="D")
    redeem = pd.Series(redeem).where(rng.random(n) < 0.85)
    gender = rng.choice(["F", "M", "U"], size=n, p=[0.45, 0.25, 0.30])
    pd.DataFrame({"client_id": ids, "first_issue_date": pd.Series(issue).dt.strftime("%Y-%m-%d %H:%M:%S"),
                  "first_redeem_date": redeem.dt.strftime("%Y-%m-%d %H:%M:%S"), "age": age,
                  "gender": gender}).to_csv(out / "clients.csv.gz", index=False)

    # ---- purchases (mỗi dòng = một sản phẩm trong một giao dịch), ghi từng khối khách để không tốn RAM
    activity = rng.lognormal(1.8, 0.8, n)                 # số giao dịch kỳ vọng trong cửa sổ
    lapse = rng.exponential(25, n).clip(0, 110)          # số ngày đã ngừng mua trước ngày cuối
    n_txn = rng.poisson(activity)
    window = (END - START).days
    n_lines_total, txn_counter = 0, 0
    with gzip.open(out / "purchases.csv.gz", "wt", newline="", compresslevel=3) as fh:
        for b0 in range(0, n, 20_000):
            blk = np.arange(b0, min(n, b0 + 20_000))
            rows_client = np.repeat(blk, n_txn[blk])
            m = len(rows_client)
            if m == 0:
                continue
            day = rng.random(m) * np.maximum(window - lapse[rows_client], 1)
            dt = START + pd.to_timedelta(day, unit="D")
            txn_ids = np.char.add("t", np.char.zfill(np.arange(txn_counter, txn_counter + m).astype(str), 11))
            txn_counter += m
            purchase_sum = rng.gamma(2.0, 250, m).round(2)
            reg_spent = -np.where(rng.random(m) < 0.15, rng.integers(5, 200, m), 0).astype(float)
            lines = rng.integers(1, 9, m)
            rep = np.repeat(np.arange(m), lines)
            pd.DataFrame({
                "client_id": ids[rows_client][rep], "transaction_id": txn_ids[rep],
                "transaction_datetime": dt.strftime("%Y-%m-%d %H:%M:%S").to_numpy()[rep],
                "regular_points_received": (purchase_sum * 0.01).round(1)[rep],
                "express_points_received": np.where(rng.random(m) < 0.1, 10.0, 0.0)[rep],
                "regular_points_spent": reg_spent[rep],
                "express_points_spent": -np.where(rng.random(m) < 0.05, 10.0, 0.0)[rep],
                "purchase_sum": purchase_sum[rep],
                "store_id": np.char.add("s", rng.integers(0, 300, m).astype(str))[rep],
                "product_id": np.char.add("p", rng.integers(0, 5000, len(rep)).astype(str)),
                "product_quantity": rng.integers(1, 4, len(rep)),
                "trn_sum_from_iss": rng.gamma(2.0, 40, len(rep)).round(2), "trn_sum_from_red": 0.0,
            }).to_csv(fh, header=(b0 == 0), index=False)
            n_lines_total += len(rep)

    # ---- uplift_train: một nửa khách, T ~ 50/50, Y theo mô hình có hiệu ứng không đồng nhất
    lab = rng.choice(n, size=n // 2, replace=False)
    T = (rng.random(len(lab)) < 0.5).astype(int)
    act, lap = np.log1p(n_txn[lab]), lapse[lab]
    p0 = sigmoid(-0.6 + 0.55 * act - 0.02 * lap)
    tau = 0.16 * sigmoid((lap - 25) / 8) * sigmoid((act - 1.2) * 2) - 0.03 * sigmoid((act - 2.6) * 3)
    p = np.clip(p0 + T * tau, 0, 1)
    Y = (rng.random(len(lab)) < p).astype(int)
    pd.DataFrame({"client_id": ids[lab], "treatment_flg": T, "target": Y}).to_csv(out / "uplift_train.csv.gz",
                                                                                  index=False)
    print(f"Đã sinh {n:,} clients, {n_lines_total:,} dòng purchases, {len(lab):,} khách có nhãn "
          f"(T=1 {T.mean():.3f}, Y=1 {Y.mean():.3f}, ATE thật {tau.mean():.4f}) -> {out}")


if __name__ == "__main__":
    main()
