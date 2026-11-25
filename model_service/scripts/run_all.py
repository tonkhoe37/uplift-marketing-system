#!/usr/bin/env python3
"""Chạy lần lượt toàn bộ pipeline.

    python scripts/run_all.py --config config.synthetic.yaml --synthetic   # chạy thử trên dữ liệu giả
    python scripts/run_all.py --config config.yaml                         # dữ liệu thật (đã tải Criteo)

Thứ tự: audit -> prepare -> train -> stability -> freeze -> evaluate_test -> export_demo.
Với dữ liệu thật, nên chạy từng bước, đọc research/data_audit.md và điền research/protocol.md
trước khi chạy freeze.
"""
from __future__ import annotations

import audit
import evaluate_test
import export_demo
import freeze
import make_synthetic
import prepare
import stability
import train
from _common import ROOT, log, parser


def main(argv=None):
    ap = parser(__doc__)
    ap.add_argument("--synthetic", action="store_true", help="Sinh dữ liệu giả trước khi chạy")
    ap.add_argument("--n", type=int, default=400_000, help="Số dòng dữ liệu giả")
    ap.add_argument("--fast", action="store_true", help="Lưới tham số rút gọn")
    args = ap.parse_args(argv)
    c = ["--config", args.config]
    if args.synthetic:
        art = ROOT / "artifacts"
        for f in ("freeze.json", "evaluation_report.json"):   # dữ liệu giả: cho phép chạy lại từ đầu
            (art / f).unlink(missing_ok=True)
        make_synthetic.main(c + ["--n", str(args.n)])
    steps = [("audit", audit.main, c), ("prepare", prepare.main, c),
             ("train", train.main, c + (["--fast"] if args.fast else [])), ("stability", stability.main, c),
             ("freeze", freeze.main, c), ("evaluate_test", evaluate_test.main, c), ("export_demo", export_demo.main, c)]
    for name, fn, a in steps:
        log(f"\n================ {name} ================")
        fn(a)
    log("\nHOÀN TẤT. Chạy service:  uvicorn app.main:app --port 8001")


if __name__ == "__main__":
    main()
