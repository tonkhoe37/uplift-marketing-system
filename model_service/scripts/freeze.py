#!/usr/bin/env python3
"""Bước 4 — Khóa protocol trước khi mở tập test.

    python scripts/freeze.py [--config config.yaml]

Lưu hash của research/protocol.md và config, cùng các mô hình đã chọn, vào artifacts/freeze.json.
Sau bước này: không train lại, không đổi protocol. scripts/evaluate_test.py chỉ chạy khi hash khớp.
"""
from __future__ import annotations

import hashlib

from _common import get_config, log, parser, read_json, write_json
from uplift.report import now_iso


def main(argv=None):
    ap = parser(__doc__)
    ap.add_argument("--force", action="store_true")
    args = ap.parse_args(argv)
    cfg = get_config(args)
    art = cfg.artifacts_dir
    if not (art / "model_meta.json").exists():
        raise SystemExit("Chưa có artifacts/model_meta.json. Chạy scripts/train.py trước.")
    if not cfg.protocol_path.exists():
        raise SystemExit(f"Chưa có {cfg.protocol_path}. Viết protocol trước khi khóa.")
    report = art / "evaluation_report.json"
    if report.exists() and read_json(report).get("test_evaluated") and not args.force:
        raise SystemExit("Tập test đã được đánh giá. Không khóa lại protocol.")
    if not (art / "stability.json").exists():
        log("CẢNH BÁO: chưa có artifacts/stability.json (Q7 sẽ là null). Nên chạy scripts/stability.py trước.")

    meta = read_json(art / "model_meta.json")
    freeze = {
        "frozen_at": now_iso(),
        "protocol_sha256": hashlib.sha256(cfg.protocol_path.read_bytes()).hexdigest(),
        "config": cfg.path.name,
        "config_sha256": cfg.sha256(),
        "model_version": meta["model_version"],
        "default_variant": meta["default_variant"],
        "chosen": {k: {"base": v["base"], "params": v["params"]} for k, v in meta["chosen"].items()},
        "k_primary_pct": cfg["evaluation"]["k_primary_pct"],
        "k_grid_pct": cfg["evaluation"]["k_grid_pct"],
    }
    write_json(art / "freeze.json", freeze)
    log(f"Đã khóa protocol lúc {freeze['frozen_at']} (model {freeze['model_version']}). Giờ mới được chạy "
        "scripts/evaluate_test.py, và chỉ chạy một lần.")


if __name__ == "__main__":
    main()
