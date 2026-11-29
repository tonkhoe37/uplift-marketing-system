"""Kiểm tra scripts/build_x5.py trên dữ liệu nhỏ tự tạo (đúng cấu trúc 3 file X5)."""
import sys
from pathlib import Path

import numpy as np
import pandas as pd

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / "scripts"))
import build_x5  # noqa: E402


def _write(tmp: Path):
    pd.DataFrame({"client_id": ["a", "b", "c"], "treatment_flg": [1, 0, 1], "target": [1, 0, 0]}) \
        .to_csv(tmp / "uplift_train.csv", index=False)
    pd.DataFrame({
        "client_id": ["a", "b", "c", "z"],
        "first_issue_date": ["2018-01-01 10:00:00", "2018-06-01 00:00:00", "2019-05-01 00:00:00", "2018-01-01"],
        "first_redeem_date": ["2018-02-01 10:00:00", "2019-04-01 00:00:00", None, None],
        "age": [30, 1901, 45, 20], "gender": ["F", "M", "U", "F"],
    }).to_csv(tmp / "clients.csv", index=False)
    rows = [  # a: 2 giao dịch (t1 có 2 dòng sản phẩm), b: 1 giao dịch; z không có nhãn; c chưa mua
        ("a", "t1", "2019-03-01 12:00:00", 100.0, "s1", 1.0, 0.0, -5.0, 0.0),
        ("a", "t1", "2019-03-01 12:00:00", 100.0, "s1", 1.0, 0.0, -5.0, 0.0),
        ("a", "t2", "2019-01-01 12:00:00", 50.0, "s2", 0.5, 0.0, 0.0, 0.0),
        ("b", "t3", "2019-03-10 08:00:00", 20.0, "s1", 0.2, 0.0, 0.0, 0.0),
        ("z", "t4", "2019-03-17 09:00:00", 999.0, "s9", 9.0, 0.0, 0.0, 0.0),
    ]
    pd.DataFrame(rows, columns=build_x5.TXN_COLS[:3] + ["purchase_sum", "store_id", "regular_points_received",
                                                        "express_points_received", "regular_points_spent",
                                                        "express_points_spent"]).to_csv(tmp / "purchases.csv", index=False)


def test_build_x5_features(tmp_path):
    _write(tmp_path)
    out = tmp_path / "x5.parquet"
    build_x5.main(["--dir", str(tmp_path), "--out", str(out), "--chunksize", "2"])  # chunk nhỏ: giao dịch vắt qua chunk
    df = pd.read_parquet(out).set_index("client_id")
    assert list(df.columns) == build_x5.FEATURES + ["treatment_flg", "target"]
    assert len(df) == 3                                    # chỉ khách có nhãn
    a, b, c = df.loc["a"], df.loc["b"], df.loc["c"]
    # ngày tham chiếu = giao dịch cuối của TOÀN BỘ purchases (khách z, 17/3) + 1 ngày = 18/3/2019
    assert a["n_transactions"] == 2 and a["total_spend"] == 150
    assert a["avg_items_per_txn"] == 1.5 and a["n_stores"] == 2
    assert a["n_transactions_30d"] == 1 and a["spend_30d"] == 100
    assert np.isclose(a["recency_days"], 16.5) and a["regular_points_spent"] == 5
    assert a["has_redeemed"] == 1 and np.isclose(a["days_issue_to_redeem"], 31)
    assert a["gender_f"] == 1 and a["age"] == 30
    assert np.isnan(b["age"])                              # tuổi 1901 -> trống
    assert b["has_redeemed"] == 0                          # đổi điểm SAU ngày tham chiếu -> chưa xảy ra
    assert np.isnan(c["days_since_issue"])                 # làm thẻ sau ngày tham chiếu -> trống
    assert c["n_transactions"] == 0 and np.isnan(c["recency_days"])
