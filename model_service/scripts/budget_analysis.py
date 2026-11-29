#!/usr/bin/env python3
"""Bước mở rộng (chạy SAU evaluate_test.py): đường ngân sách + phân tích bổ sung.

    python scripts/budget_analysis.py [--config config.yaml]

- Không train lại, không chọn lại mô hình, không đổi kết luận chính thức: dùng đúng các mô hình đã khóa.
- Tính trên CẢ validation và test: frontend chọn mức K tốt nhất trên validation rồi đo lại trên test
  (để tách lựa chọn và đánh giá cho giả định kinh tế cố định).
- Ghi thêm 2 trường tùy chọn vào artifacts/evaluation_report.json: `budget_curves`, `supplementary_analysis`,
  và ghi research/budget_analysis.md. Chạy lại được nhiều lần (kết quả giống nhau vì seed cố định).
"""
from __future__ import annotations

import joblib
import math

from _common import get_config, log, parser, read_json
from uplift import budget as B
from uplift import metrics as M
from uplift.data import load_split, xty
from uplift.evaluate import UPLIFT_VARIANTS, policy_of, score_models
from uplift.report import write_report

GRID = list(range(0, 101))                 # mức tặng 0..100% khách, bước 1%


def orders_for(df, feats, models):
    X, T, Y = xty(df, feats)
    tie = df["row_id"].to_numpy()
    sc = score_models(models, X)
    scores = {k: sc[k][0] for k in ("response", *UPLIFT_VARIANTS)}
    full = {k: M.rank_order(s, tie) for k, s in scores.items()}
    orders = {"random": None, "response": full["response"]}
    for v in UPLIFT_VARIANTS:
        orders[v] = full[v][scores[v][full[v]] > 0]
    return T, Y, orders


def main(argv=None):
    args = parser(__doc__).parse_args(argv)
    cfg = get_config(args)
    art = cfg.artifacts_dir
    rep_path = art / "evaluation_report.json"
    if not rep_path.exists() or not read_json(rep_path).get("test_evaluated"):
        raise SystemExit("Chưa đánh giá test. Chạy  python scripts/evaluate_test.py  trước.")
    report = read_json(rep_path)
    meta = read_json(art / "model_meta.json")
    e = meta["propensity"]
    feats = cfg.features
    ev = cfg["evaluation"]
    n_boot, seed = ev["n_bootstrap"], ev["bootstrap_seed"] + 7
    models = {k: joblib.load(art / "models" / f"{k}.joblib") for k in ("response", "s_learner", "t_learner")}

    splits = {}
    for name, split in (("validation", "val"), ("test", "test")):
        df = load_split(cfg, split)
        log(f"Đường ngân sách trên {name}: {len(df):,} khách, bootstrap {n_boot} lần ...")
        T, Y, orders = orders_for(df, feats, models)
        curves = B.budget_curves(T, Y, e, orders, GRID, n_boot, seed)
        pols = []
        for key, row in curves.items():
            method, variant = policy_of(key)
            pols.append({"method": method, "variant": variant, **row})
        splits[name] = {"n": int(len(df)), "policies": pols}
        if name == "test":
            test_T, test_Y, test_orders, n_test = T, Y, orders, len(df)

    report["budget_curves"] = {
        "variance_version": 2,
        "grid_pct": GRID,
        "uplift_default_variant": meta["default_variant"],
        "n_bootstrap": n_boot,
        "definition": ("Với mức tặng x% khách (xếp theo điểm từng phương pháp; Uplift chỉ tặng score > 0): "
                       "n_offers = số suất; incremental = số khách mua tăng thêm (IPW); treated_purchases = số khách mua "
                       "của nhóm được chọn khi được tặng (IPW, Σ T·Y/e). Lợi nhuận = m·incremental − c·n_offers − "
                       "d·treated_purchases. var/cov của (I, N, P) từ paired Poisson bootstrap; d_* là của chênh lệch so với Response."),
        "splits": splits,
    }

    # ---- phân tích bổ sung (sau khi xem test): ước lượng Hajek
    pcts = list(ev["k_grid_pct"])
    sel = {k: o for k, o in test_orders.items() if o is not None}
    hj = B.hajek_rows(test_T, test_Y, sel, n_test, pcts, n_boot, seed + 1)
    rows = []
    for key, vals in hj.items():
        method, variant = policy_of(key)
        for p, (v, lo, hi, dv, dlo, dhi) in zip(pcts, vals, strict=True):
            rows.append({"method": method, "variant": variant, "target_k_pct": p, "incremental": v,
                         "ci95_lower": lo, "ci95_upper": hi,
                         "delta_vs_response": None if dv is None or not all(math.isfinite(x) for x in (dv, dlo, dhi)) else {"value": dv, "ci95_lower": dlo, "ci95_upper": dhi}})
    report["supplementary_analysis"] = {
        "post_hoc": True,
        "estimator": "difference_in_means",
        "description": ("PHÂN TÍCH BỔ SUNG, làm sau khi đã xem kết quả test; KHÔNG thay đổi kết luận chính thức. "
                        "Incremental@K = số khách được chọn × (tỷ lệ mua nhóm được tặng − tỷ lệ mua nhóm không tặng) "
                        "trong chính nhóm được chọn. Ít nhiễu hơn IPW khi tỷ lệ mua cao vì không phụ thuộc việc số "
                        "người được tặng trong nhóm lệch ngẫu nhiên. CI 95% bằng paired bootstrap."),
        "k_grid_pct": pcts,
        "rows": rows,
    }
    write_report(report, rep_path)

    # ---- bản tóm tắt cho báo cáo
    L = ["# Phân tích mở rộng (sau khi đánh giá test)", "",
         "> Không thay đổi kết luận chính thức trong `results.md`. Dùng đúng các mô hình đã khóa.", "",
         "## 1. Phân tích bổ sung: ước lượng bằng chênh lệch tỷ lệ mua trong nhóm được chọn", "",
         "| Chính sách | K | Khách mua tăng thêm [CI 95%] | Δ so với Response [CI 95%] |", "|---|---|---|---|"]
    for r in rows:
        name = r["method"] + (f" {r['variant']}" if r["variant"] else "")
        d = r["delta_vs_response"]
        ds = "—" if d is None else f"{d['value']:+.1f} [{d['ci95_lower']:+.1f}; {d['ci95_upper']:+.1f}]"
        L.append(f"| {name} | {r['target_k_pct']}% | {r['incremental']:.1f} [{r['ci95_lower']:.1f}; {r['ci95_upper']:.1f}] | {ds} |")
    L += ["", "## 2. Đường ngân sách trên test (trích một số mức K)", "",
          "Lợi nhuận(K) = m × số khách mua tăng thêm − c × số suất − d × số khách mua của nhóm được tặng "
          "(m, c, d do người dùng nhập trên trang Tối ưu ngân sách).", "",
          "| Chính sách | K | Số suất | Khách mua tăng thêm | Số khách mua khi được tặng |", "|---|---|---|---|---|"]
    for p in splits["test"]["policies"]:
        name = p["method"] + (f" {p['variant']}" if p["variant"] else "")
        for x in (5, 10, 20, 30, 50):
            L.append(f"| {name} | {x}% | {p['n_offers'][x]:,.0f} | {p['incremental'][x]:.1f} | {p['treated_purchases'][x]:.1f} |")
    out_md = cfg.research_dir / "budget_analysis.md"
    out_md.write_text("\n".join(L) + "\n", encoding="utf-8")

    k0 = ev["k_primary_pct"]
    for r in rows:
        if r["target_k_pct"] == k0 and r["delta_vs_response"]:
            d = r["delta_vs_response"]
            log(f"  Bổ sung K={k0}% {r['variant']}: {r['incremental']:.1f}; Δ vs Response {d['value']:+.1f} "
                f"[{d['ci95_lower']:+.1f}; {d['ci95_upper']:+.1f}]")
    log(f"Đã ghi budget_curves + supplementary_analysis vào {rep_path} và {out_md}")


if __name__ == "__main__":
    main()
