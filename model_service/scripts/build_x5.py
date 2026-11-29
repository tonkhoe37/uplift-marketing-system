#!/usr/bin/env python3
"""Dựng bảng feature cho X5 RetailHero từ 3 file gốc -> data/raw/x5.parquet.

    python scripts/build_x5.py                          # đọc từ data/raw/x5/
    python scripts/build_x5.py --dir D:/tai_ve/x5       # thư mục chứa file đã tải tay
    python scripts/build_x5.py --dir data/synthetic --out data/synthetic/x5.parquet   # dữ liệu giả

Đầu vào (csv, csv.gz hoặc parquet; tên file chứa các chữ sau):
    uplift_train : client_id, treatment_flg, target          (~200 nghìn khách có nhãn)
    clients      : client_id, first_issue_date, first_redeem_date, age, gender
    purchases    : lịch sử mua TRƯỚC chiến dịch, mỗi dòng là một sản phẩm trong một giao dịch (~45,8 triệu dòng)

Đầu ra: mỗi khách một dòng gồm client_id, các feature trong FEATURES, treatment_flg, target.

Quy tắc chống rò rỉ dữ liệu:
    - Ngày tham chiếu = ngày giao dịch cuối cùng trong purchases + 1 ngày (purchases là lịch sử trước chiến dịch).
    - Ngày làm thẻ / ngày đổi điểm đầu tiên SAU ngày tham chiếu coi như chưa xảy ra.
    - Không dùng gì từ uplift_train ngoài nhãn T và Y.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

import numpy as np
import pandas as pd

ROOT = Path(__file__).resolve().parent.parent

FEATURES = [
    "age", "gender_f", "gender_m", "days_since_issue", "has_redeemed", "days_issue_to_redeem",
    "n_transactions", "n_transactions_30d", "total_spend", "spend_30d", "avg_check",
    "recency_days", "tenure_days", "n_stores", "avg_items_per_txn",
    "regular_points_received", "express_points_received", "regular_points_spent", "express_points_spent",
]

TXN_COLS = ["client_id", "transaction_id", "transaction_datetime", "purchase_sum", "store_id",
            "regular_points_received", "express_points_received", "regular_points_spent", "express_points_spent"]
NUM_TXN = ["purchase_sum", "regular_points_received", "express_points_received",
           "regular_points_spent", "express_points_spent"]


def log(msg: str) -> None:
    print(msg, flush=True)


# ------------------------------------------------------------------ đọc file
def find_files(base: Path, name: str) -> list[Path]:
    """Tìm file có tên chứa `name` (csv / csv.gz / parquet), kể cả trong thư mục con."""
    exts = (".csv", ".csv.gz", ".parquet")
    hits = sorted(p for p in base.rglob("*") if p.is_file() and name in p.name.lower()
                  and p.name.lower().endswith(exts))
    if not hits:
        raise SystemExit(f"Không tìm thấy file '{name}' (csv/csv.gz/parquet) trong {base}. "
                         "Chạy  python scripts/download_x5.py  hoặc chỉ đúng thư mục bằng --dir.")
    parquet = [p for p in hits if p.suffix == ".parquet"]
    if parquet:                      # có thể bị chia thành nhiều phần (part-0000x.parquet)
        return parquet
    return [hits[0]]


def iter_chunks(paths: list[Path], usecols: list[str], chunksize: int):
    for p in paths:
        if p.suffix == ".parquet":
            import pyarrow.parquet as pq
            for batch in pq.ParquetFile(p).iter_batches(batch_size=chunksize, columns=usecols):
                yield batch.to_pandas()
        else:
            yield from pd.read_csv(p, usecols=usecols, chunksize=chunksize)


def read_all(paths: list[Path], usecols: list[str]) -> pd.DataFrame:
    return pd.concat(list(iter_chunks(paths, usecols, 1_000_000)), ignore_index=True)


# ------------------------------------------------------------------ purchases -> giao dịch -> khách
def _hash(col: pd.Series) -> np.ndarray:
    """Chuỗi -> số nguyên 64 bit (giống nhau giữa các chunk) để tiết kiệm RAM."""
    return pd.util.hash_pandas_object(col.astype(str), index=False).to_numpy()


def load_transactions(paths: list[Path], keep_ids: list[str], chunksize: int) -> tuple[pd.DataFrame, str, int]:
    """Gộp các dòng sản phẩm thành giao dịch (chỉ giữ khách trong uplift_train).

    Mọi cột chuỗi được đổi sang số ngay trong từng chunk, nên RAM chỉ tốn cỡ vài trăm MB cho toàn bộ X5.
    Trả về (bảng giao dịch, thời điểm giao dịch muộn nhất trong TOÀN BỘ purchases, số dòng đã đọc)."""
    id_to_idx = pd.Series(np.arange(len(keep_ids), dtype=np.int32), index=pd.Index(keep_ids))
    parts, n_rows, max_dt = [], 0, ""
    for i, chunk in enumerate(iter_chunks(paths, TXN_COLS, chunksize), 1):
        n_rows += len(chunk)
        max_dt = max(max_dt, chunk["transaction_datetime"].astype(str).max())   # chuỗi ISO so sánh theo thời gian
        cidx = chunk["client_id"].astype(str).map(id_to_idx)
        chunk = chunk[cidx.notna().to_numpy()]
        if chunk.empty:
            continue
        small = pd.DataFrame({
            "txn": _hash(chunk["transaction_id"]),
            "cidx": cidx[cidx.notna()].astype(np.int32).to_numpy(),
            "dt": pd.to_datetime(chunk["transaction_datetime"].astype(str)).to_numpy(),
            "store": _hash(chunk["store_id"]),
            **{c: pd.to_numeric(chunk[c], errors="coerce").astype(np.float64).to_numpy() for c in NUM_TXN},
        })
        g = small.groupby("txn", sort=False)
        first = g.first()
        first["n_lines"] = g.size()
        parts.append(first)
        del chunk, small
        if i % 5 == 0:
            log(f"    đã đọc {n_rows:,} dòng purchases ...")
    if not parts:
        raise SystemExit("purchases không có giao dịch nào của khách trong uplift_train.")
    txn = pd.concat(parts)
    del parts
    if txn.index.has_duplicates:                     # giao dịch nằm vắt qua hai chunk -> gộp lại
        agg = {c: "first" for c in txn.columns if c != "n_lines"}
        agg["n_lines"] = "sum"
        txn = txn.groupby(level=0, sort=False).agg(agg)
    txn = txn.reset_index(drop=True)
    txn["client_id"] = np.asarray(keep_ids, dtype=object)[txn["cidx"].to_numpy()]
    return txn.rename(columns={"dt": "transaction_datetime", "store": "store_id"}).drop(columns="cidx"), max_dt, n_rows


def client_purchase_features(txn: pd.DataFrame, ref: pd.Timestamp) -> pd.DataFrame:
    t = txn.copy()
    t["recent"] = t["transaction_datetime"] >= ref - pd.Timedelta(days=30)
    t["spend_recent"] = np.where(t["recent"], t["purchase_sum"], 0.0)
    g = t.groupby("client_id", sort=False)
    out = pd.DataFrame({
        "n_transactions": g.size(),
        "n_transactions_30d": g["recent"].sum(),
        "total_spend": g["purchase_sum"].sum(),
        "spend_30d": g["spend_recent"].sum(),
        "first_txn": g["transaction_datetime"].min(),
        "last_txn": g["transaction_datetime"].max(),
        "n_stores": g["store_id"].nunique(),
        "n_lines": g["n_lines"].sum(),
        "regular_points_received": g["regular_points_received"].sum(),
        "express_points_received": g["express_points_received"].sum(),
        # điểm đã tiêu được ghi là số âm -> lấy trị tuyệt đối cho dễ hiểu
        "regular_points_spent": g["regular_points_spent"].sum().abs(),
        "express_points_spent": g["express_points_spent"].sum().abs(),
    })
    out["avg_check"] = out["total_spend"] / out["n_transactions"]
    out["avg_items_per_txn"] = out["n_lines"] / out["n_transactions"]
    out["recency_days"] = (ref - out["last_txn"]).dt.total_seconds() / 86400
    out["tenure_days"] = (ref - out["first_txn"]).dt.total_seconds() / 86400
    return out.drop(columns=["first_txn", "last_txn", "n_lines"])


# ------------------------------------------------------------------ clients
def client_profile_features(clients: pd.DataFrame, ref: pd.Timestamp) -> tuple[pd.DataFrame, dict]:
    c = clients.set_index("client_id")
    issue = pd.to_datetime(c["first_issue_date"], errors="coerce")
    redeem = pd.to_datetime(c["first_redeem_date"], errors="coerce")
    stats = {"issue_after_ref": int((issue > ref).sum()), "redeem_after_ref": int((redeem > ref).sum())}
    issue = issue.where(issue <= ref)
    redeem = redeem.where(redeem <= ref)            # đổi điểm sau ngày tham chiếu = chưa xảy ra lúc chạy chiến dịch
    age = pd.to_numeric(c["age"], errors="coerce")
    stats["age_invalid"] = int((~age.between(14, 100)).sum())
    gender = c["gender"].astype(str).str.upper()
    out = pd.DataFrame(index=c.index)
    out["age"] = age.where(age.between(14, 100))    # tuổi âm hoặc > 100 là lỗi nhập -> để trống
    out["gender_f"] = (gender == "F").astype(float)
    out["gender_m"] = (gender == "M").astype(float)
    out["days_since_issue"] = (ref - issue).dt.total_seconds() / 86400
    out["has_redeemed"] = redeem.notna().astype(float)
    out["days_issue_to_redeem"] = (redeem - issue).dt.total_seconds() / 86400
    return out, stats


# ------------------------------------------------------------------ main
def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--dir", default="data/raw/x5", help="Thư mục chứa uplift_train, clients, purchases")
    ap.add_argument("--out", default="data/raw/x5.parquet")
    ap.add_argument("--chunksize", type=int, default=2_000_000)
    args = ap.parse_args(argv)
    base = Path(args.dir) if Path(args.dir).is_absolute() else ROOT / args.dir
    out_path = Path(args.out) if Path(args.out).is_absolute() else ROOT / args.out

    f_train, f_clients, f_purch = (find_files(base, n) for n in ("uplift_train", "clients", "purchases"))
    log(f"uplift_train: {[p.name for p in f_train]}\nclients     : {[p.name for p in f_clients]}\n"
        f"purchases   : {[p.name for p in f_purch]}")

    train = read_all(f_train, ["client_id", "treatment_flg", "target"])
    train["client_id"] = train["client_id"].astype(str)
    if train["client_id"].duplicated().any():
        raise SystemExit("uplift_train có client_id trùng.")
    log(f"uplift_train: {len(train):,} khách | T=1 {train['treatment_flg'].mean():.4f} | "
        f"Y=1 {train['target'].mean():.4f}")
    ids = train["client_id"].astype(str).tolist()

    log("Đọc purchases và gộp thành giao dịch (file lớn, mất vài phút) ...")
    txn, max_dt, n_rows = load_transactions(f_purch, ids, args.chunksize)
    ref = pd.Timestamp(max_dt).normalize() + pd.Timedelta(days=1)
    log(f"  {n_rows:,} dòng sản phẩm -> {len(txn):,} giao dịch của khách có nhãn. "
        f"Ngày tham chiếu = {ref.date()} (giao dịch cuối {max_dt})")

    pf = client_purchase_features(txn, ref)
    clients = read_all(f_clients, ["client_id", "first_issue_date", "first_redeem_date", "age", "gender"])
    clients["client_id"] = clients["client_id"].astype(str)
    clients = clients[clients["client_id"].isin(set(ids))]
    cf, cstats = client_profile_features(clients, ref)

    df = train.set_index("client_id").join(cf, how="left").join(pf, how="left")
    no_purchase = df["n_transactions"].isna()
    for col in ("n_transactions", "n_transactions_30d", "total_spend", "spend_30d", "n_stores",
                "regular_points_received", "express_points_received", "regular_points_spent", "express_points_spent"):
        df[col] = df[col].fillna(0.0)            # chưa mua lần nào -> 0; recency, avg_check... để trống
    df = df.reset_index()
    out = pd.DataFrame({"client_id": df["client_id"].astype(str)})
    for f in FEATURES:
        out[f] = df[f].astype(np.float32)
    out["treatment_flg"] = df["treatment_flg"].astype(np.int8)
    out["target"] = df["target"].astype(np.int8)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    out.to_parquet(out_path, index=False)
    summary = {
        "source_dir": str(base), "output": str(out_path), "n_clients": len(out),
        "purchase_rows_read": n_rows, "transactions_kept": len(txn),
        "reference_date": str(ref.date()), "last_purchase_datetime": max_dt,
        "clients_without_purchases": int(no_purchase.sum()),
        "age_missing": int(df["age"].isna().sum()),
        **cstats, "features": FEATURES,
    }
    out_path.with_name(out_path.stem + "_build.json").write_text(
        json.dumps(summary, ensure_ascii=False, indent=2), encoding="utf-8")
    log(f"Đã ghi {len(out):,} khách × {len(FEATURES)} feature -> {out_path}")
    log(f"  khách chưa có giao dịch: {summary['clients_without_purchases']:,} | ngày làm thẻ sau ngày tham chiếu: "
        f"{cstats['issue_after_ref']:,} | ngày đổi điểm sau ngày tham chiếu: {cstats['redeem_after_ref']:,} "
        f"| tuổi không hợp lệ: {cstats['age_invalid']:,}")


if __name__ == "__main__":
    sys.exit(main())
