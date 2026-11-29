#!/usr/bin/env python3
"""Chạy lần lượt toàn bộ pipeline.

    python scripts/run_all.py                                          # X5 thật (đã chạy scripts/download_x5.py)
    python scripts/run_all.py --config config.synthetic.yaml --synthetic   # chạy thử trên dữ liệu giả cấu trúc X5

Thứ tự: audit -> prepare -> train -> stability -> freeze -> evaluate_test -> budget_analysis (mở rộng) -> export_demo.
Protocol (research/protocol.md) đã chốt sẵn nên chạy một mạch được; evaluate_test chỉ chạy được một lần.
Dữ liệu giả ghi vào các thư mục *_synthetic riêng, không đụng tới kết quả thật.
"""
from __future__ import annotations

import shutil

import audit
import budget_analysis
import build_x5
import evaluate_test
import export_demo
import freeze
import make_synthetic
import prepare
import stability
import train
from _common import ROOT, get_config, log, parser


def main(argv=None):
    ap = parser(__doc__)
    ap.add_argument("--synthetic", action="store_true", help="Sinh dữ liệu giả cấu trúc X5 trước khi chạy")
    ap.add_argument("--n", type=int, default=30_000, help="Số khách của dữ liệu giả (một nửa có nhãn)")
    ap.add_argument("--fast", action="store_true", help="Lưới tham số rút gọn")
    args = ap.parse_args(argv)
    cfg = get_config(args)
    c = ["--config", args.config]
    if args.synthetic:
        if not cfg.mock:
            raise SystemExit("--synthetic chỉ dùng với config có dataset.mock = true (không ghi đè kết quả thật).")
        for f in ("freeze.json", "evaluation_report.json"):   # dữ liệu giả: cho phép chạy lại từ đầu
            (cfg.artifacts_dir / f).unlink(missing_ok=True)
        if not cfg.protocol_path.exists():                     # dùng protocol thật làm mẫu để freeze chạy được
            cfg.protocol_path.parent.mkdir(parents=True, exist_ok=True)
            shutil.copy(ROOT / "research" / "protocol.md", cfg.protocol_path)
        make_synthetic.main(["--n", str(args.n), "--out", "data/synthetic"])
        build_x5.main(["--dir", "data/synthetic", "--out", str(cfg.data_path)])
    steps = [("audit", audit.main, c), ("prepare", prepare.main, c),
             ("train", train.main, c + (["--fast"] if args.fast else [])), ("stability", stability.main, c),
             ("freeze", freeze.main, c), ("evaluate_test", evaluate_test.main, c), ("budget_analysis", budget_analysis.main, c),
             ("export_demo", export_demo.main, c)]
    for name, fn, a in steps:
        log(f"\n================ {name} ================")
        fn(a)
    hint = "" if cfg.artifacts_dir.name == "artifacts" else f" (đặt MODEL_ARTIFACT_DIR={cfg.artifacts_dir.name})"
    log(f"\nHOÀN TẤT. Chạy service:  python -m uvicorn app.main:app --port 8001{hint}")


if __name__ == "__main__":
    main()
