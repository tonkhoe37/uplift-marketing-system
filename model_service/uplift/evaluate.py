"""Tính toàn bộ kết quả đánh giá trên một tập (validation hoặc test) và dựng EvaluationReport."""
from __future__ import annotations

import os
import platform
import time

import numpy as np
import pandas as pd

from . import metrics as M
from .bootstrap import ci95, paired_bootstrap
from .data import make_ids, xty
from .models import random_scores
from .report import LIMITATIONS_BASE, QUALITY_LABELS, dataset_block, decide_conclusion, now_iso, treatment_block

UPLIFT_VARIANTS = ("s_learner", "t_learner")
POLICY_KEYS = ("random", "response", "s_learner", "t_learner")


def policy_of(key: str) -> tuple[str, str | None]:
    return ("uplift", key) if key in UPLIFT_VARIANTS else (key, None)


def score_models(models: dict, X: np.ndarray) -> dict[str, tuple]:
    return {k: models[k].predict(X) for k in ("response", "s_learner", "t_learner")}


def inc_at_pct(score: np.ndarray, u: np.ndarray, tie: np.ndarray, pct: float, positive_only: bool) -> float:
    k = M.k_from_pct(len(u), pct)
    return M.incremental_at_k(score, u, k, positive_only, tie=tie)[0]


def _environment() -> str:
    try:
        mem_gb = os.sysconf("SC_PAGE_SIZE") * os.sysconf("SC_PHYS_PAGES") / 1024 ** 3
        mem = f", RAM {mem_gb:.1f} GB"
    except (ValueError, OSError, AttributeError):
        mem = ""
    return f"{platform.system()} {platform.machine()}, {os.cpu_count()} CPU{mem}, Python {platform.python_version()}"


def _score_ms_per_1k(model, X: np.ndarray, repeats: int = 3) -> float:
    Xs = X[:1000]
    best = float("inf")
    for _ in range(repeats):
        t0 = time.perf_counter()
        model.predict(Xs)
        best = min(best, time.perf_counter() - t0)
    return best * 1000 * (1000 / max(1, len(Xs)))


def _random_ms_per_1k(ids: list[str]) -> float:
    t0 = time.perf_counter()
    random_scores(ids[:1000], 42)
    return (time.perf_counter() - t0) * 1000 * (1000 / max(1, min(1000, len(ids))))


def evaluate(df: pd.DataFrame, features: list[str], e: float, models: dict, meta: dict, cfg_eval: dict,
             stability: dict | None, split_name: str = "test") -> tuple[dict, dict]:
    """Trả (report, extra). extra chứa số liệu phụ (outcome phụ, random theo seed) cho results.md."""
    X, T, Y = xty(df, features)
    tie = df["row_id"].to_numpy()
    n = len(df)
    u = M.ipw_contrib(T, Y, e)
    pcts = list(cfg_eval["k_grid_pct"])
    primary = cfg_eval["k_primary_pct"]
    default_variant = meta["default_variant"]

    sc = score_models(models, X)
    scores = {"response": sc["response"][0], "s_learner": sc["s_learner"][0], "t_learner": sc["t_learner"][0]}

    # ---- thứ tự xếp hạng (cố định) cho từng chính sách
    full_order = {k: M.rank_order(s, tie) for k, s in scores.items()}
    sel_order = {"response": full_order["response"]}
    for v in UPLIFT_VARIANTS:
        o = full_order[v]
        sel_order[v] = o[scores[v][o] > 0]          # Uplift chỉ chọn score > 0

    # ---- giá trị điểm
    point, selected = {}, {}
    for p in pcts:
        k = M.k_from_pct(n, p)
        point[("random", p)], selected[("random", p)] = M.random_expected(u, k), k
        for key in ("response", *UPLIFT_VARIANTS):
            o = sel_order[key][:k]
            point[(key, p)], selected[(key, p)] = float(u[o].sum()), int(len(o))

    # ---- bootstrap ghép cặp
    boot = paired_bootstrap(u, {"random": None, **sel_order}, pcts, cfg_eval["n_bootstrap"],
                            cfg_eval["bootstrap_seed"])

    def delta(a: str, b: str, j: int, p: float) -> dict:
        val = point[(a, p)] - point[(b, p)]
        lo, hi = ci95(boot[a][:, j] - boot[b][:, j], val)
        return {"value": val, "ci95_lower": lo, "ci95_upper": hi}

    results = []
    for key in POLICY_KEYS:
        method, variant = policy_of(key)
        for j, p in enumerate(pcts):
            k = M.k_from_pct(n, p)
            lo, hi = ci95(boot[key][:, j], point[(key, p)])
            results.append({
                "method": method, "variant": variant, "target_k_pct": p, "k": k, "k_pct": 100 * k / n,
                "selected_count": selected[(key, p)], "incremental_conversions_at_k": point[(key, p)],
                "ci95_lower": lo, "ci95_upper": hi,
                "delta_vs_random": None if key == "random" else delta(key, "random", j, p),
                "delta_vs_response": delta(key, "response", j, p) if key in UPLIFT_VARIANTS else None,
            })

    def row(key: str, p: float) -> dict:
        method, variant = policy_of(key)
        return next(r for r in results if r["method"] == method and r["variant"] == variant
                    and r["target_k_pct"] == p)

    # ---- Qini / AUUC
    step = cfg_eval["qini_step_pct"]
    xs = list(range(0, 101, step))
    if xs[-1] != 100:
        xs.append(100)
    qdef = ("Cumulative incremental conversions (IPW), KHÔNG trừ baseline: y(x) = Σ u_i của top x% khách "
            "khi xếp TOÀN BỘ tập theo score giảm dần (không áp quy tắc score > 0). Random = giá trị kỳ vọng.")
    curves, auucs = [], []
    for key in POLICY_KEYS:
        method, variant = policy_of(key)
        ys = M.random_qini_curve(u, xs) if key == "random" else M.qini_curve(scores[key], u, xs,
                                                                           order=full_order[key])
        curves.append({"method": method, "variant": variant, "x_pct": xs, "y": ys,
                       "y_unit": "incremental_conversions", "definition": qdef})
        auucs.append({"method": method, "variant": variant, "value": M.auuc(xs, ys),
                      "definition": "Diện tích hình thang dưới đường Qini ở trên, trục x chuẩn hóa về [0, 1]."})
    auuc_of = {(a["method"], a["variant"]): a["value"] for a in auucs}

    # ---- chẩn đoán
    smd = M.smd_per_feature(X, T)
    max_smd = float(np.nanmax(np.abs(smd)))
    ate, ate_lo, ate_hi = M.diff_in_means_ci(T, Y)
    resp_auc = M.auc(Y[T == 1], scores["response"][T == 1])
    calib = [{"method": "uplift", "variant": v, "n_bins": cfg_eval["n_calibration_bins"],
              "bins": M.calibration_bins(scores[v], T, Y, tie, cfg_eval["n_calibration_bins"])}
             for v in UPLIFT_VARIANTS]
    cal_def = next(c for c in calib if c["variant"] == default_variant)["bins"]
    obs = [b["observed_uplift"] for b in cal_def]
    pred = [b["predicted_uplift_mean"] for b in cal_def]
    rho = M.spearman(pred, obs)

    # ---- thẻ chất lượng
    d_primary = row(default_variant, primary)
    q7_runs = q7_pos = None
    if stability:
        runs = stability["runs"]
        q7_runs = len(runs)
        q7_pos = sum(1 for r in runs if r[default_variant]["delta_vs_response"] > 0)
    checks = [
        ("Q1", max_smd < 0.1, round(max_smd, 4), "max |SMD| < 0.1",
         f"Tính trên {n} dòng tập {split_name}, {len(features)} feature."),
        ("Q2", ate_lo > 0, round(ate, 6), "cận dưới CI 95% của ATE > 0",
         f"ATE = {ate:.6f}, CI95 [{ate_lo:.6f}, {ate_hi:.6f}]. Chỉ mang tính thông tin."),
        ("Q3", None if resp_auc is None else resp_auc >= 0.60,
         None if resp_auc is None else round(resp_auc, 4), "AUC >= 0.60",
         "AUC của Response model trên nhóm T=1 của tập đánh giá."),
        ("Q4", bool(obs[0] > obs[-1] and rho > 0), f"bin1={obs[0]:.5f}, bin10={obs[-1]:.5f}, spearman={rho:.3f}",
         "observed(bin1) > observed(bin10) và Spearman > 0", f"Xét cho default_variant = {default_variant}."),
        ("Q5", auuc_of[("uplift", default_variant)] > auuc_of[("random", None)],
         round(auuc_of[("uplift", default_variant)], 4), f"> AUUC Random = {auuc_of[('random', None)]:.4f}",
         f"Xét cho default_variant = {default_variant}."),
        ("Q6", d_primary["delta_vs_response"]["ci95_lower"] > 0,
         round(d_primary["delta_vs_response"]["value"], 4),
         f"cận dưới CI 95% > 0 (CI: [{d_primary['delta_vs_response']['ci95_lower']:.4f}, "
         f"{d_primary['delta_vs_response']['ci95_upper']:.4f}])",
         f"Δ Incremental@{primary}% của {default_variant} so với Response trên tập {split_name}."),
        ("Q7", None if q7_runs is None else q7_pos >= max(1, q7_runs - 1),
         None if q7_runs is None else f"{q7_pos}/{q7_runs}", ">= 4/5 lần Δ > 0 (đo trên validation)",
         "Chưa chạy scripts/stability.py" if q7_runs is None else "Chia lại train/validation, đo trên validation."),
    ]
    quality = [{"id": i, "label": QUALITY_LABELS[i], "passed": None if p is None else bool(p), "value": v,
                "threshold": t, "notes": nt} for i, p, v, t, nt in checks]
    passed = {q["id"]: q["passed"] for q in quality}

    level, supports = decide_conclusion(passed["Q6"], d_primary["delta_vs_random"]["ci95_lower"], passed["Q7"],
                                        d_primary["delta_vs_response"]["value"])
    text = _conclusion_text(level, default_variant, primary, d_primary, meta)
    limitations = list(meta.get("limitations") or LIMITATIONS_BASE)
    limitations += meta.get("extra_limitations", [])

    # ---- Random theo nhiều seed (đối chiếu với giá trị kỳ vọng)
    ids = make_ids(tie)
    seeds = list(range(cfg_eval["random_policy_seeds"]))
    rand_seed_vals = {p: [] for p in pcts}
    for s in seeds:
        rs = random_scores(ids, s)
        o = M.rank_order(rs, tie)
        for p in pcts:
            rand_seed_vals[p].append(float(u[o[:M.k_from_pct(n, p)]].sum()))
    rand_note = "; ".join(f"K={p}%: TB {np.mean(v):.2f}, min {np.min(v):.2f}, max {np.max(v):.2f} "
                          f"(kỳ vọng {point[('random', p)]:.2f})" for p, v in rand_seed_vals.items())

    # ---- stability block
    stab_entries = [{"method": "random", "variant": None, "k_pct": float(primary), "n_runs": len(seeds),
                     "positive_delta_vs_random_runs": None, "positive_delta_vs_response_runs": None,
                     "notes": f"Random chạy {len(seeds)} seed trên tập {split_name}: {rand_note}"}]
    if stability:
        runs = stability["runs"]
        stab_entries.append({"method": "response", "variant": None, "k_pct": float(primary), "n_runs": len(runs),
                             "positive_delta_vs_random_runs": sum(r["response"]["delta_vs_random"] > 0 for r in runs),
                             "positive_delta_vs_response_runs": None,
                             "notes": "Chia lại train/validation, đo trên validation. Đếm số lần Δ > 0, "
                                      "không đồng nghĩa có ý nghĩa thống kê."})
        for v in UPLIFT_VARIANTS:
            stab_entries.append({"method": "uplift", "variant": v, "k_pct": float(primary), "n_runs": len(runs),
                                 "positive_delta_vs_random_runs": sum(r[v]["delta_vs_random"] > 0 for r in runs),
                                 "positive_delta_vs_response_runs": sum(r[v]["delta_vs_response"] > 0 for r in runs),
                                 "notes": "Chia lại train/validation, đo trên validation."})

    # ---- runtime
    env = _environment()
    runtime = [{"method": "random", "variant": None, "train_seconds": None,
                "score_ms_per_1k_rows": round(_random_ms_per_1k(ids), 3), "peak_ram_mb": None,
                "environment": env, "notes": "Không cần train."}]
    for key in ("response", *UPLIFT_VARIANTS):
        method, variant = policy_of(key)
        runtime.append({"method": method, "variant": variant,
                        "train_seconds": meta["chosen"][key].get("train_seconds"),
                        "score_ms_per_1k_rows": round(_score_ms_per_1k(models[key], X), 3), "peak_ram_mb": None,
                        "environment": env,
                        "notes": f"Mô hình nền {meta['chosen'][key]['base']} {meta['chosen'][key]['params']}"})

    report = {
        "evaluation_status": "completed",
        "mock": bool(meta["dataset"]["mock"]),
        "generated_at": now_iso(),
        "model_version": meta["model_version"],
        "dataset": dataset_block(meta),
        "treatment": treatment_block(meta),
        "outcome": meta["outcome"],
        "evaluation_split": split_name,
        "model_frozen_before_test": split_name == "test",
        "test_evaluated": split_name == "test",
        "n_evaluated": n,
        "n_test": n if split_name == "test" else None,
        "k_grid_pct": pcts,
        "k_primary_pct": primary,
        "estimator": {"name": "ipw", "description": "u_i = T_i·Y_i/e − (1−T_i)·Y_i/(1−e); Incremental@K = Σ u_i "
                                                    "trên các khách được chọn. e hằng số (dữ liệu RCT)."},
        "ci_method": {"name": "paired_bootstrap", "n_bootstrap": cfg_eval["n_bootstrap"], "unit": "customer"},
        "propensity": {"type": "constant", "value": e, "verified": bool(meta["treatment"]["verified"]),
                       "source": "Tỷ lệ T=1 trên tập train", "notes": meta.get("propensity_notes")},
        "results": results,
        "auuc": auucs,
        "qini_curves": curves,
        "stability": stab_entries,
        "runtime": runtime,
        "diagnostics": {
            "randomization_check": {"n_treated": int((T == 1).sum()), "n_control": int((T == 0).sum()),
                                    "treatment_rate": float(T.mean()), "max_abs_smd": max_smd,
                                    "n_features_smd_gt_0_1": int((np.abs(smd) > 0.1).sum()),
                                    "passed": bool(max_smd < 0.1)},
            "ate": {"value": ate, "ci95_lower": ate_lo, "ci95_upper": ate_hi},
            "response_model_auc": resp_auc,
            "uplift_calibration": calib,
            "quality_checks": quality,
        },
        "segment_profile": segment_profile(
            X, T, Y, features, meta.get("feature_descriptions") or {},
            {"all": np.arange(n), "response": sel_order["response"][:M.k_from_pct(n, primary)],
             "uplift": sel_order[default_variant][:M.k_from_pct(n, primary)]},
            {"all": "Tất cả khách", "response": f"Response chọn (top {primary}%)",
             "uplift": f"Uplift chọn (top {primary}%)"}, primary, default_variant),
        "conclusion": {"level": level, "supports_uplift_over_baselines": supports, "text": text,
                       "limitations": limitations},
        "error_message": None,
    }

    # ---- phân tích phụ: outcome thứ hai (vd visit), dùng cùng điểm số
    extra = {"random_seed_values": rand_seed_vals, "smd": smd.tolist()}
    if "Y2" in df.columns:
        Y2 = df["Y2"].to_numpy(dtype=np.int8)
        u2 = M.ipw_contrib(T, Y2, e)
        a2 = M.diff_in_means_ci(T, Y2)
        sec = {"ate": {"value": a2[0], "ci95_lower": a2[1], "ci95_upper": a2[2]}, "incremental": {}}
        for p in pcts:
            k = M.k_from_pct(n, p)
            sec["incremental"][p] = {
                "random": M.random_expected(u2, k),
                **{key: float(u2[sel_order[key][:k]].sum()) for key in ("response", *UPLIFT_VARIANTS)}}
        extra["secondary"] = sec
    return report, extra


def segment_profile(X: np.ndarray, T: np.ndarray, Y: np.ndarray, features: list[str], descriptions: dict,
                    groups: dict[str, np.ndarray], labels: dict[str, str], k_pct: float, variant: str) -> dict:
    """Chân dung từng nhóm khách (tất cả / Response chọn / Uplift chọn tại K chính) trên tập đánh giá.

    - Tỷ lệ mua thực tế ở nhóm không được tặng (control) và được tặng (treatment), chênh lệch kèm CI 95%:
      cho thấy nhóm đó "vốn đã mua" bao nhiêu và ưu đãi làm tăng thêm bao nhiêu.
    - Trung bình từng feature và độ lệch chuẩn hóa so với toàn bộ khách: cho thấy mỗi phương pháp chọn kiểu khách nào.
    """
    Xd = X.astype(np.float64)
    mean_all = np.nanmean(Xd, axis=0)
    std_all = np.nanstd(Xd, axis=0)
    out_groups, means = [], {}
    for key, idx in groups.items():
        t, y = T[idx], Y[idx]
        d, lo, hi = M.diff_in_means_ci(t, y)
        out_groups.append({
            "key": key, "label": labels[key], "n": int(len(idx)),
            "control_purchase_rate": float(y[t == 0].mean()) if (t == 0).any() else None,
            "treated_purchase_rate": float(y[t == 1].mean()) if (t == 1).any() else None,
            "observed_uplift": d, "ci95_lower": lo, "ci95_upper": hi,
        })
        with np.errstate(invalid="ignore"):
            means[key] = np.nanmean(Xd[idx], axis=0) if len(idx) else np.full(len(features), np.nan)
    feats = []
    for j, f in enumerate(features):
        row = {"name": f, "description": descriptions.get(f), "mean": {k: means[k][j] for k in groups}, "std_diff_vs_all": {}}
        for k in groups:
            if k != "all":
                row["std_diff_vs_all"][k] = (means[k][j] - mean_all[j]) / std_all[j] if std_all[j] > 0 else 0.0
        feats.append(row)
    feats.sort(key=lambda r: -abs(r["std_diff_vs_all"].get("uplift", 0.0) or 0.0))
    return {"k_pct": k_pct, "uplift_variant": variant, "groups": out_groups, "features": feats,
            "definition": "Nhóm Response/Uplift = khách được mỗi phương pháp chọn tại K chính trên tập đánh giá. "
                          "Tỷ lệ mua tính riêng trong nhóm control và nhóm treatment; chênh lệch là uplift quan sát được. "
                          "std_diff_vs_all = (trung bình nhóm − trung bình tất cả) / độ lệch chuẩn của tất cả."}


def _conclusion_text(level: str, variant: str, primary: float, row: dict, meta: dict) -> str:
    d = row["delta_vs_response"]
    dr = row["delta_vs_random"]
    base = (f"Tại K = {primary}%, Uplift ({variant}) tạo thêm ước lượng {row['incremental_conversions_at_k']:.2f} "
            f"lượt mua tăng thêm; Δ so với Response = {d['value']:.2f} (CI95 [{d['ci95_lower']:.2f}, {d['ci95_upper']:.2f}]), "
            f"Δ so với Random = {dr['value']:.2f} (CI95 [{dr['ci95_lower']:.2f}, {dr['ci95_upper']:.2f}]). ")
    msg = {"evidence": "Có bằng chứng Uplift tốt hơn cả Response và Random tại K chính, và kết quả ổn định.",
           "no_improvement": "Uplift không tốt hơn Response tại K chính.",
           "insufficient": "Chưa đủ bằng chứng để kết luận Uplift tốt hơn (CI chứa 0 hoặc chưa ổn định)."}[level]
    prefix = "MOCK — KHÔNG PHẢI KẾT QUẢ THẬT. " if meta["dataset"]["mock"] else ""
    return prefix + base + msg
