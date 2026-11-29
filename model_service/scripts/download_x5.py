#!/usr/bin/env python3
"""Tải X5 RetailHero Uplift (uplift_train, clients, purchases) vào data/raw/x5/, rồi dựng data/raw/x5.parquet.

    python scripts/download_x5.py                 # tải + dựng feature
    python scripts/download_x5.py --no-build      # chỉ tải
    python scripts/download_x5.py --skip-download # đã có file trong data/raw/x5/ (vd. tải tay) -> chỉ dựng feature

Nguồn (thử lần lượt):
  1. Bản lưu của thư viện scikit-uplift (S3), kiểm tra MD5 giống trong thư viện.
  2. HuggingFace: dllllb/retailhero-uplift (cần  pip install huggingface_hub).
  3. Nếu cả hai hỏng: tải tay tại https://ods.ai/competitions/x5-retailhero-uplift-modeling/data
     (cần đăng nhập), giải nén vào data/raw/x5/ rồi chạy lại với --skip-download.

Dung lượng: purchases khoảng 1 GB nén (~4 GB khi giải nén); không cần giải nén, script đọc thẳng .csv.gz.
"""

from __future__ import annotations

import argparse
import hashlib
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(Path(__file__).resolve().parent))

S3 = {  # tên file -> (url, md5) lấy từ sklift.datasets.fetch_x5
    "uplift_train.csv.gz": (
        "https://sklift.s3.eu-west-2.amazonaws.com/uplift_train.csv.gz",
        "2720bbb659daa9e0989b2777b6a42d19",
    ),
    "clients.csv.gz": (
        "https://sklift.s3.eu-west-2.amazonaws.com/clients.csv.gz",
        "b9cdeb2806b732771de03e819b3354c5",
    ),
    "purchases.csv.gz": (
        "https://sklift.s3.eu-west-2.amazonaws.com/purchases.csv.gz",
        "48d2de13428e24e8b61d66fef02957a8",
    ),
}
HF_REPO = "pytorch-lifestream/retailhero-uplift"


def log(msg: str) -> None:
    print(msg, flush=True)


def md5_of(path: Path) -> str:
    h = hashlib.md5()
    with open(path, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()


def fetch(url: str, dest: Path) -> None:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    tmp = dest.with_suffix(dest.suffix + ".part")
    with urllib.request.urlopen(req, timeout=60) as r, open(tmp, "wb") as f:
        total, done = int(r.headers.get("Content-Length") or 0), 0
        while True:
            chunk = r.read(1 << 20)
            if not chunk:
                break
            f.write(chunk)
            done += len(chunk)
            if total:
                sys.stdout.write(f"\r  {done / 1e6:8.1f} / {total / 1e6:.1f} MB")
                sys.stdout.flush()
    print()
    tmp.replace(dest)


def try_s3(dest_dir: Path) -> bool:
    for name, (url, md5) in S3.items():
        dest = dest_dir / name
        if dest.exists() and md5_of(dest) == md5:
            log(f"Đã có {name} (MD5 khớp), bỏ qua.")
            continue
        try:
            log(f"Đang tải {url}")
            fetch(url, dest)
        except Exception as e:  # noqa: BLE001
            log(f"  Lỗi: {e}")
            return False
        if md5_of(dest) != md5:
            log(f"  {name}: MD5 không khớp, file hỏng.")
            dest.unlink(missing_ok=True)
            return False
        log(f"  {name}: MD5 khớp.")
    return True


def try_hf(dest_dir: Path) -> bool:
    try:
        from huggingface_hub import snapshot_download
    except ImportError:
        log(
            "Chưa có huggingface_hub. Chạy:  pip install huggingface_hub  rồi chạy lại."
        )
        return False
    try:
        log(f"Đang tải từ HuggingFace {HF_REPO} ...")
        snapshot_download(
            repo_id=HF_REPO,
            repo_type="dataset",
            local_dir=str(dest_dir / "hf"),
            allow_patterns=["*uplift_train*", "*clients*", "*purchases*"],
        )
        return True
    except Exception as e:  # noqa: BLE001
        log(f"  Lỗi: {e}")
        return False


def main(argv=None):
    ap = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    ap.add_argument("--dir", default="data/raw/x5")
    ap.add_argument("--no-build", action="store_true")
    ap.add_argument("--skip-download", action="store_true")
    args = ap.parse_args(argv)
    dest_dir = ROOT / args.dir
    dest_dir.mkdir(parents=True, exist_ok=True)

    if not args.skip_download:
        ok = try_s3(dest_dir) or try_hf(dest_dir)
        if not ok:
            raise SystemExit(
                "Không tải được tự động. Tải tay tại https://ods.ai/competitions/x5-retailhero-uplift-modeling/data,\n"
                f"giải nén uplift_train.csv, clients.csv, purchases.csv vào {dest_dir}\n"
                "rồi chạy:  python scripts/download_x5.py --skip-download"
            )
    if not args.no_build:
        import build_x5

        build_x5.main(["--dir", str(dest_dir)])


if __name__ == "__main__":
    main()
