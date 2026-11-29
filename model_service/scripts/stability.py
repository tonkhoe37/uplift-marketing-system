#!/usr/bin/env python3
"""Bước 3 — Kiểm tra độ ổn định (Q7): chia lại train/validation nhiều lần, train lại cấu hình đã chọn,
đo Δ Incremental@K chính trên VALIDATION (không đụng tập test).

    python scripts/stability.py [--config config.yaml]
"""
from __future__ import annotations

import pandas as pd

from _common import get_config, log, parser, read_json, write_json
from uplift import metrics as M
from uplift.data import load_split, propensity, stratified_sample, stratified_split, xty
from uplift.models import MODEL_CLASSES


def main(argv=None):
    args = parser(__doc__).parse_args(argv)
    cfg = get_config(args)
    art = cfg.artifacts_dir
    meta = read_json(art / "model_meta.json")
    feats = cfg.features
    primary = cfg["evaluation"]["k_primary_pct"]
    sp = cfg["split"]
    pool = pd.concat([load_split(cfg, "train"), load_split(cfg, "val")], ignore_index=True)
    seeds = cfg["evaluation"]["stability_seeds"][: cfg["evaluation"]["stability_runs"]]
    log(f"Ổn định: {len(seeds)} lần chia lại trên {len(pool):,} dòng (train + validation)")

    runs = []
    for seed in seeds:
        tr, va = stratified_split(pool, sp["val_frac"], seed)
        tr = stratified_sample(tr, sp["max_train_rows"], seed + 100)
        e = propensity(tr)
        Xtr, Ttr, Ytr = xty(tr, feats)
        Xva, Tva, Yva = xty(va, feats)
        tie = va["row_id"].to_numpy()
        u = M.ipw_contrib(Tva, Yva, e)
        k = M.k_from_pct(len(va), primary)
        inc = {"random": M.random_expected(u, k)}
        for key in ("response", "s_learner", "t_learner"):
            c = meta["chosen"][key]
            m = MODEL_CLASSES[key](c["base"], c["params"], cfg["models"]["random_state"]).fit(Xtr, Ttr, Ytr)
            inc[key] = M.incremental_at_k(m.predict(Xva)[0], u, k, key != "response", tie=tie)[0]
        run = {"seed": seed, "n_val": len(va), "incremental": inc,
               "response": {"delta_vs_random": inc["response"] - inc["random"]}}
        for v in ("s_learner", "t_learner"):
            run[v] = {"delta_vs_random": inc[v] - inc["random"], "delta_vs_response": inc[v] - inc["response"]}
        runs.append(run)
        log(f"  seed {seed}: Inc@{primary}% random {inc['random']:.2f} | response {inc['response']:.2f} | "
            f"S {inc['s_learner']:.2f} | T {inc['t_learner']:.2f}")

    dv = meta["default_variant"]
    pos = sum(r[dv]["delta_vs_response"] > 0 for r in runs)
    write_json(art / "stability.json", {"k_primary_pct": primary, "default_variant": dv, "runs": runs})
    log(f"{dv}: Δ so với Response > 0 trong {pos}/{len(runs)} lần. Đã lưu {cfg.artifacts_dir.name}/stability.json")


if __name__ == "__main__":
    main()
