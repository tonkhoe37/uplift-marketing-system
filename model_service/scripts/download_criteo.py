#!/usr/bin/env python3
"""Tải Criteo Uplift Prediction Dataset v2.1 và lưu thành data/raw/criteo.parquet.

    python scripts/download_criteo.py              # toàn bộ 13.979.592 dòng (~311 MB tải về)
    python scripts/download_criteo.py --percent10  # lấy ngẫu nhiên 10% (máy yếu / chạy thử)
    python scripts/download_criteo.py --file đường/dẫn/criteo-research-uplift-v2.1.csv.gz   # đã tải tay

Nguồn (thử lần lượt): link chính thức của Criteo, sau đó bản sao trên GitHub.
File tải về được kiểm tra SHA-256 khớp với bản v2.1 chính thức.
Không dùng scikit-uplift vì link S3 trong thư viện đã hỏng (404).
"""
from __future__ import annotations

import hashlib
import sys
import urllib.request
from pathlib import Path

import numpy as np
import pandas as pd

from _common import ROOT, get_config, log, parser

URLS = [
    "https://go.criteo.net/criteo-research-uplift-v2.1.csv.gz",
    "https://github.com/jszymon/uplift_sklearn_data/releases/download/Criteo/criteo-research-uplift-v2.1.csv.gz",
]
SHA256 = "2716e1bf0fd157a93b5bf86924d9088419dfbac2022c6cd90030220634f616dc"
N_ROWS = 13_979_592
FEATURES = [f"f{i}" for i in range(12)]
INT_COLS = ["treatment", "conversion", "visit", "exposure"]


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def download(dest: Path) -> None:
    for url in URLS:
        try:
            log(f"Đang tải {url}")
            req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
            with urllib.request.urlopen(req, timeout=60) as r, open(dest, "wb") as f:
                total = int(r.headers.get("Content-Length") or 0)
                done = 0
                while True:
                    chunk = r.read(1 << 20)
                    if not chunk:
                        break
                    f.write(chunk)
                    done += len(chunk)
                    if total:
                        sys.stdout.write(f"\r  {done / 1e6:7.1f} / {total / 1e6:.1f} MB")
                        sys.stdout.flush()
            print()
            if sha256_of(dest) == SHA256:
                log("  Checksum SHA-256 khớp bản v2.1 chính thức.")
                return
            log("  Checksum KHÔNG khớp, thử nguồn khác...")
        except Exception as e:  # noqa: BLE001
            log(f"  Không tải được: {e}")
    raise SystemExit("Không tải được từ nguồn nào. Tải tay file criteo-research-uplift-v2.1.csv.gz từ một trong các "
                     f"link sau rồi chạy lại với --file:\n  " + "\n  ".join(URLS))


def main(argv=None):
    ap = parser(__doc__)
    ap.add_argument("--percent10", action="store_true", help="Chỉ giữ ngẫu nhiên 10%% số dòng")
    ap.add_argument("--file", help="Dùng file .csv.gz đã tải sẵn")
    args = ap.parse_args(argv)
    cfg = get_config(args)

    if args.file:
        gz = Path(args.file)
        if sha256_of(gz) != SHA256:
            log("CẢNH BÁO: checksum file không khớp bản v2.1 chính thức.")
    else:
        gz = ROOT / "data" / "raw" / "criteo-research-uplift-v2.1.csv.gz"
        gz.parent.mkdir(parents=True, exist_ok=True)
        if gz.exists() and sha256_of(gz) == SHA256:
            log(f"Đã có {gz} (checksum khớp), bỏ qua bước tải.")
        else:
            download(gz)

    log("Đang đọc CSV và chuyển sang Parquet (vài phút)...")
    dtypes = {**{f: np.float32 for f in FEATURES}, **{c: np.int8 for c in INT_COLS}}
    parts = []
    rng = np.random.default_rng(2026)
    for chunk in pd.read_csv(gz, dtype=dtypes, chunksize=2_000_000):
        if args.percent10:
            chunk = chunk[rng.random(len(chunk)) < 0.10]
        parts.append(chunk)
    df = pd.concat(parts, ignore_index=True)
    df = df[FEATURES + INT_COLS]
    if not args.percent10 and len(df) != N_ROWS:
        log(f"CẢNH BÁO: số dòng {len(df):,} khác {N_ROWS:,} của bản v2.1.")
    out = cfg.data_path
    out.parent.mkdir(parents=True, exist_ok=True)
    df.to_parquet(out, index=False)
    log(f"Đã lưu {len(df):,} dòng, cột {list(df.columns)} -> {out}")
    log("Có thể xóa file .csv.gz để tiết kiệm dung lượng.")


if __name__ == "__main__":
    main()
