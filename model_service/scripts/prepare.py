#!/usr/bin/env python3
"""Bước 1 — Chia dữ liệu train / validation / test và tính propensity.

    python scripts/prepare.py [--config config.yaml]
"""
from __future__ import annotations

from _common import get_config, log, parser
from uplift.data import load_raw, propensity, save_splits, split_all, to_model_frame
from uplift.report import now_iso


def main(argv=None):
    args = parser(__doc__).parse_args(argv)
    cfg = get_config(args)
    log(f"Đọc dữ liệu {cfg.data_path} ...")
    df = to_model_frame(cfg, load_raw(cfg))
    log(f"  {len(df):,} dòng, tỷ lệ T=1 {df['T'].mean():.4f}, tỷ lệ Y=1 {df['Y'].mean():.5f}")
    splits = split_all(cfg, df)
    e = propensity(splits["train"])
    e_test = float(splits["test"]["T"].mean())
    meta = {
        "created_at": now_iso(), "config": cfg.path.name, "config_sha256": cfg.sha256(),
        "dataset": cfg["dataset"]["name"], "n_total": len(df),
        "n": {k: len(v) for k, v in splits.items()},
        "positives": {k: int(v["Y"].sum()) for k, v in splits.items()},
        "treated": {k: int(v["T"].sum()) for k, v in splits.items()},
        "propensity_train": e, "propensity_test": e_test, "split": cfg["split"],
    }
    save_splits(cfg, splits, meta)
    for k, v in splits.items():
        log(f"  {k:5s}: {len(v):>10,} dòng | T=1 {v['T'].mean():.4f} | Y=1 {v['Y'].mean():.5f}")
    log(f"  propensity e (train) = {e:.4f} | trên test = {e_test:.4f}")
    log(f"Đã lưu vào {cfg.processed_dir} và artifacts/split_meta.json")


if __name__ == "__main__":
    main()
