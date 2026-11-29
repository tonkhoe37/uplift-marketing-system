#!/usr/bin/env python3
"""Bước 2 — Train Response, S-Learner, T-Learner; chọn mô hình CHỈ dựa trên validation.

    python scripts/train.py [--config config.yaml] [--fast]

- Response: chọn theo AUC trên validation.
- S-Learner, T-Learner: mỗi loại chọn cấu hình có Incremental@K chính lớn nhất trên validation.
- default_variant = variant (S hoặc T) có Incremental@K chính lớn hơn trên validation.
Lưu artifacts/models/*.joblib và artifacts/model_meta.json.
"""
from __future__ import annotations

from datetime import datetime, timezone

import joblib

from _common import get_config, log, parser, write_json
from uplift import metrics as M
from uplift.data import load_split, load_split_meta, xty
from uplift.models import MODEL_CLASSES, param_grid
from uplift.report import now_iso


def main(argv=None):
    ap = parser(__doc__)
    ap.add_argument("--fast", action="store_true", help="Chỉ thử cấu hình đầu tiên của mỗi mô hình nền (chạy thử)")
    ap.add_argument("--force", action="store_true", help="Cho phép train lại dù protocol đã khóa (KHÔNG khuyến khích)")
    args = ap.parse_args(argv)
    cfg = get_config(args)
    art = cfg.artifacts_dir
    if (art / "freeze.json").exists() and not args.force:
        raise SystemExit("Protocol đã khóa (artifacts/freeze.json). Không train lại sau khi khóa. "
                         "Nếu thật sự cần, xóa freeze.json hoặc dùng --force và ghi lý do vào protocol.")

    feats = cfg.features
    split_meta = load_split_meta(cfg)
    e = split_meta["propensity_train"]
    train, val = load_split(cfg, "train"), load_split(cfg, "val")
    Xtr, Ttr, Ytr = xty(train, feats)
    Xva, Tva, Yva = xty(val, feats)
    tie_va = val["row_id"].to_numpy()
    u_va = M.ipw_contrib(Tva, Yva, e)
    primary = cfg["evaluation"]["k_primary_pct"]
    rs = cfg["models"]["random_state"]

    grid = param_grid(cfg["models"])
    if args.fast:
        grid = [next(g for g in grid if g[0] == "lr"), next(g for g in grid if g[0] == "hgb")]
    log(f"Train {len(train):,} dòng, validation {len(val):,} dòng, e = {e:.4f}, {len(grid)} cấu hình / mô hình")

    table, best = [], {}
    for key in ("response", "s_learner", "t_learner"):
        for base, params in grid:
            m = MODEL_CLASSES[key](base, params, rs).fit(Xtr, Ttr, Ytr)
            score, _, _ = m.predict(Xva)
            positive_only = key != "response"
            inc = M.incremental_at_k(score, u_va, M.k_from_pct(len(val), primary), positive_only, tie=tie_va)[0]
            auc = M.auc(Yva[Tva == 1], score[Tva == 1]) if key == "response" else None
            metric = auc if key == "response" else inc
            table.append({"model": key, "base": base, "params": params, "val_auc": auc,
                          f"val_incremental_at_{primary}": inc, "train_seconds": round(m.train_seconds, 2)})
            log(f"  {key:10s} {base:3s} {params} -> AUC {auc if auc is None else round(auc, 4)} | "
                f"Inc@{primary}% {inc:.2f} | {m.train_seconds:.1f}s")
            if key not in best or (metric is not None and metric > best[key][0]):
                best[key] = (metric, m, inc)

    inc_s, inc_t = best["s_learner"][2], best["t_learner"][2]
    default_variant = "t_learner" if inc_t >= inc_s else "s_learner"
    (art / "models").mkdir(parents=True, exist_ok=True)
    chosen = {}
    for key, (metric, m, inc) in best.items():
        joblib.dump(m, art / "models" / f"{key}.joblib")
        chosen[key] = {**m.describe(), "train_seconds": round(m.train_seconds, 2),
                       "val_metric": metric, f"val_incremental_at_{primary}": inc}

    ds = cfg["dataset"]
    date = datetime.now(timezone.utc).strftime("%Y%m%d")
    model_version = f"{ds['short']}-{default_variant.split('_')[0]}-{chosen[default_variant]['base']}-{date}"
    t = cfg["treatment"]
    meta = {
        "model_version": model_version,
        "feature_schema_version": cfg["service"]["feature_schema_version"],
        "features": feats,
        "feature_descriptions": cfg.feature_descriptions,
        "dataset": {"name": ds["name"], "version": ds.get("version"), "source_url": ds.get("source_url"),
                    "mock": bool(ds["mock"])},
        "treatment": {k: t[k] for k in ("treatment_id", "treatment_code", "control_code", "label", "verified")},
        "treatment_source": t["source"],
        "outcome": cfg.outcome_col,
        "default_variant": default_variant,
        "propensity": e,
        "propensity_notes": f"e trên train = {e:.4f}; trên test = {split_meta['propensity_test']:.4f}",
        "chosen": chosen,
        "max_batch_size": cfg["service"]["max_batch_size"],
        **({"limitations": list(cfg["report"]["limitations"])} if cfg.raw.get("report", {}).get("limitations") else {}),
        "config": cfg.path.name,
        "config_sha256": cfg.sha256(),
        "created_at": now_iso(),
    }
    write_json(art / "model_meta.json", meta)
    write_json(art / "validation_results.json", {"primary_k_pct": primary, "rows": table,
                                                  "default_variant": default_variant})
    log(f"\nChọn: response={chosen['response']['base']} {chosen['response']['params']}, "
        f"s_learner={chosen['s_learner']['base']}, t_learner={chosen['t_learner']['base']}")
    log(f"default_variant = {default_variant} (Inc@{primary}% trên validation: S={inc_s:.2f}, T={inc_t:.2f})")
    log(f"model_version = {model_version}. Đã lưu {art.name}/models/ và {art.name}/model_meta.json")


if __name__ == "__main__":
    main()
