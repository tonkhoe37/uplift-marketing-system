#!/usr/bin/env python3
"""Bước 5 — Đánh giá trên tập TEST (chỉ một lần, sau khi đã khóa protocol).

    python scripts/evaluate_test.py [--config config.yaml]

Sinh artifacts/evaluation_report.json (đúng schema API), research/results.md và research/figures/*.png.
"""
from __future__ import annotations

import hashlib

import joblib

from _common import get_config, log, parser, read_json, write_json
from uplift.data import load_split
from uplift.evaluate import evaluate
from uplift.report import write_report
from uplift.results_md import write_results_md


def main(argv=None):
    ap = parser(__doc__)
    ap.add_argument("--force", action="store_true", help="Chạy lại dù test đã được đánh giá (phải ghi lý do)")
    args = ap.parse_args(argv)
    cfg = get_config(args)
    art = cfg.artifacts_dir

    # ---- chặn mở test khi chưa khóa protocol
    fz_path = art / "freeze.json"
    if not fz_path.exists():
        raise SystemExit("Chưa khóa protocol. Chạy scripts/freeze.py trước khi đánh giá trên test.")
    fz = read_json(fz_path)
    meta = read_json(art / "model_meta.json")
    if hashlib.sha256(cfg.protocol_path.read_bytes()).hexdigest() != fz["protocol_sha256"]:
        raise SystemExit("research/protocol.md đã bị sửa sau khi khóa. Không được đánh giá test.")
    if cfg.sha256() != fz["config_sha256"]:
        raise SystemExit(f"{cfg.path.name} đã bị sửa sau khi khóa. Không được đánh giá test.")
    if meta["model_version"] != fz["model_version"]:
        raise SystemExit("Mô hình hiện tại khác mô hình đã khóa. Không được đánh giá test.")
    rep_path = art / "evaluation_report.json"
    if rep_path.exists() and read_json(rep_path).get("test_evaluated") and not args.force:
        raise SystemExit("Tập test đã được đánh giá. Theo protocol chỉ đánh giá một lần.")

    stability = read_json(art / "stability.json") if (art / "stability.json").exists() else None
    models = {k: joblib.load(art / "models" / f"{k}.joblib") for k in ("response", "s_learner", "t_learner")}
    test = load_split(cfg, "test")
    log(f"Đánh giá trên test: {len(test):,} dòng, bootstrap {cfg['evaluation']['n_bootstrap']} lần ...")
    report, extra = evaluate(test, cfg.features, meta["propensity"], models, meta, cfg["evaluation"], stability,
                             split_name="test")
    write_report(report, rep_path)
    write_json(art / "evaluation_extra.json", extra)
    write_results_md(report, extra, cfg.research_dir / "results.md", cfg.research_dir / "figures")

    p = cfg["evaluation"]["k_primary_pct"]
    log(f"\nKết quả tại K = {p}%:")
    for r in report["results"]:
        if r["target_k_pct"] == p:
            name = r["method"] + (f"/{r['variant']}" if r["variant"] else "")
            log(f"  {name:20s} Incremental {r['incremental_conversions_at_k']:10.2f} "
                f"[{r['ci95_lower']:.2f}; {r['ci95_upper']:.2f}]  chọn {r['selected_count']:,}")
    for q in report["diagnostics"]["quality_checks"]:
        log(f"  {q['id']} {q['label']}: {q['passed']} ({q['value']})")
    log(f"\nKết luận: {report['conclusion']['level']} — {report['conclusion']['text']}")
    log(f"Đã ghi {rep_path}, {cfg.research_dir.name}/results.md, {cfg.research_dir.name}/figures/")


if __name__ == "__main__":
    main()
