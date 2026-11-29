"""Sinh research/results.md và các hình PNG từ evaluation_report.json (phục vụ báo cáo)."""
from __future__ import annotations

from pathlib import Path

NAMES = {("random", None): "Random", ("response", None): "Response",
         ("uplift", "s_learner"): "Uplift S-Learner", ("uplift", "t_learner"): "Uplift T-Learner"}


def _fmt(x, nd=2):
    return "—" if x is None else f"{x:.{nd}f}"


def _ci(d, nd=2):
    return "—" if d is None else f"{d['value']:.{nd}f} [{d['ci95_lower']:.{nd}f}; {d['ci95_upper']:.{nd}f}]"


def make_figures(report: dict, fig_dir: Path) -> list[str]:
    import matplotlib
    matplotlib.use("Agg")
    import matplotlib.pyplot as plt
    fig_dir.mkdir(parents=True, exist_ok=True)
    files = []
    mock = " (MOCK)" if report["mock"] else ""

    fig, ax = plt.subplots(figsize=(7, 4.5))
    for c in report["qini_curves"]:
        ax.plot(c["x_pct"], c["y"], label=NAMES[(c["method"], c["variant"])],
                linestyle="--" if c["method"] == "random" else "-")
    ax.axvline(report["k_primary_pct"], color="grey", lw=0.8, ls=":")
    ax.set_xlabel("% khách được chọn (xếp theo điểm giảm dần)")
    ax.set_ylabel("Chuyển đổi tăng thêm (ước lượng IPW)")
    ax.set_title("Qini curve" + mock)
    ax.legend()
    ax.grid(alpha=0.3)
    fig.tight_layout()
    fig.savefig(fig_dir / "qini.png", dpi=150)
    plt.close(fig)
    files.append("qini.png")

    p = report["k_primary_pct"]
    rows = [r for r in report["results"] if r["target_k_pct"] == p and r["method"] != "random"]
    fig, ax = plt.subplots(figsize=(7, 4))
    labels, vals, los, his = [], [], [], []
    for r in rows:
        d = r["delta_vs_random"]
        labels.append(NAMES[(r["method"], r["variant"])] + " − Random")
        vals.append(d["value"]); los.append(d["value"] - d["ci95_lower"]); his.append(d["ci95_upper"] - d["value"])
        if r["delta_vs_response"]:
            d = r["delta_vs_response"]
            labels.append(NAMES[(r["method"], r["variant"])] + " − Response")
            vals.append(d["value"]); los.append(d["value"] - d["ci95_lower"]); his.append(d["ci95_upper"] - d["value"])
    ax.barh(labels, vals, xerr=[los, his], color="#4C78A8", capsize=4)
    ax.axvline(0, color="black", lw=1)
    ax.set_xlabel(f"Δ chuyển đổi tăng thêm tại K = {p}% (CI 95%)")
    ax.set_title("Chênh lệch giữa các chính sách" + mock)
    fig.tight_layout()
    fig.savefig(fig_dir / "delta_ci.png", dpi=150)
    plt.close(fig)
    files.append("delta_ci.png")

    for cal in report["diagnostics"]["uplift_calibration"]:
        b = cal["bins"]
        fig, ax = plt.subplots(figsize=(7, 4))
        xs = [x["bin"] for x in b]
        ax.bar([x - 0.2 for x in xs], [x["predicted_uplift_mean"] for x in b], width=0.4, label="Dự đoán")
        obs = [x["observed_uplift"] for x in b]
        err = [[o - x["ci95_lower"] for o, x in zip(obs, b)], [x["ci95_upper"] - o for o, x in zip(obs, b)]]
        ax.bar([x + 0.2 for x in xs], obs, width=0.4, yerr=err, capsize=3, label="Thực tế (CI 95%)")
        ax.axhline(0, color="black", lw=0.8)
        ax.set_xticks(xs)
        ax.set_xlabel("Nhóm theo điểm uplift (1 = cao nhất)")
        ax.set_ylabel("Uplift (chênh lệch tỷ lệ chuyển đổi)")
        ax.set_title(f"Calibration — {NAMES[('uplift', cal['variant'])]}" + mock)
        ax.legend()
        fig.tight_layout()
        name = f"calibration_{cal['variant']}.png"
        fig.savefig(fig_dir / name, dpi=150)
        plt.close(fig)
        files.append(name)
    return files


def write_results_md(report: dict, extra: dict, out: Path, fig_dir: Path) -> None:
    figs = make_figures(report, fig_dir)
    rel = fig_dir.name
    L = [f"# Kết quả đánh giá — {report['dataset']['name']}", ""]
    if report["mock"]:
        L += ["> **MOCK — KHÔNG PHẢI KẾT QUẢ THẬT.** Kết quả trên dữ liệu giả lập, không dùng cho báo cáo.", ""]
    dg = report["diagnostics"]
    L += ["## 1. Thiết lập", "",
          f"- Model version: `{report['model_version']}`; tập đánh giá: **{report['evaluation_split']}** "
          f"({report['n_evaluated']:,} dòng); protocol khóa trước khi mở test: {report['model_frozen_before_test']}",
          f"- Treatment: {report['treatment']['label']} (đã xác minh: {report['treatment']['verified']})",
          f"- Outcome: `{report['outcome']}`; propensity e = {report['propensity']['value']:.4f}",
          f"- Ước lượng: IPW; CI 95%: paired bootstrap {report['ci_method']['n_bootstrap']} lần",
          f"- K chính: {report['k_primary_pct']}%; lưới K: {report['k_grid_pct']}", ""]

    L += ["## 2. Thẻ chất lượng", "", "| Mã | Kiểm tra | Kết quả | Giá trị | Ngưỡng |", "|---|---|---|---|---|"]
    for q in dg["quality_checks"]:
        mark = "—" if q["passed"] is None else ("✔ Đạt" if q["passed"] else "✘ Không đạt")
        esc = lambda x: str(x).replace("|", "\\|")
        L.append(f"| {q['id']} | {esc(q['label'])} | {mark} | {esc(q['value'])} | {esc(q['threshold'])} |")
    L.append("")

    L += ["## 3. Incremental@K và chênh lệch (CI 95%)", "",
          "| Chính sách | K | Số được chọn | Incremental@K [CI] | Δ vs Random [CI] | Δ vs Response [CI] |",
          "|---|---|---|---|---|---|"]
    for r in report["results"]:
        name = NAMES[(r["method"], r["variant"])]
        star = " **(K chính)**" if r["target_k_pct"] == report["k_primary_pct"] else ""
        L.append(f"| {name} | {r['target_k_pct']}%{star} | {r['selected_count']:,} | "
                 f"{r['incremental_conversions_at_k']:.2f} [{r['ci95_lower']:.2f}; {r['ci95_upper']:.2f}] | "
                 f"{_ci(r['delta_vs_random'])} | {_ci(r['delta_vs_response'])} |")
    L += ["", "| Chính sách | AUUC |", "|---|---|"]
    L += [f"| {NAMES[(a['method'], a['variant'])]} | {a['value']:.4f} |" for a in report["auuc"]]
    L += [""] + [f"![{f}]({rel}/{f})" for f in figs] + [""]

    rc, ate = dg["randomization_check"], dg["ate"]
    L += ["## 4. Kiểm tra dữ liệu", "",
          f"- Treatment: {rc['n_treated']:,} dòng; control: {rc['n_control']:,} dòng; tỷ lệ treatment {rc['treatment_rate']:.4f}",
          f"- max |SMD| = {rc['max_abs_smd']:.4f}; số feature |SMD| > 0,1: {rc['n_features_smd_gt_0_1']}",
          f"- ATE = {ate['value']:.6f} (CI95 [{ate['ci95_lower']:.6f}; {ate['ci95_upper']:.6f}])",
          f"- AUC của Response model (nhóm T=1): {_fmt(dg['response_model_auc'], 4)}", ""]

    if report.get("stability"):
        L += ["## 5. Độ ổn định và Random nhiều seed", ""]
        for s in report["stability"]:
            L.append(f"- {NAMES[(s['method'], s['variant'])]} (K={s['k_pct']:.0f}%, {s['n_runs']} lần): "
                     f"Δ>0 so với Random {s['positive_delta_vs_random_runs']}, so với Response "
                     f"{s['positive_delta_vs_response_runs']}. {s.get('notes') or ''}")
        L.append("")

    if "secondary" in extra:
        sec = extra["secondary"]
        y2 = extra.get("secondary_outcome", "visit")
        L += [f"## 6. Phân tích phụ: outcome thứ hai ({y2})", "",
              f"Dùng cùng điểm số của các mô hình (huấn luyện cho outcome chính), đo trên outcome {y2}. "
              "Chỉ để tham khảo, không thuộc kết luận chính.", "",
              f"- ATE ({y2}) = {sec['ate']['value']:.5f} (CI95 [{sec['ate']['ci95_lower']:.5f}; "
              f"{sec['ate']['ci95_upper']:.5f}])", "",
              "| K | Random | Response | Uplift S | Uplift T |", "|---|---|---|---|---|"]
        for p, v in sec["incremental"].items():
            L.append(f"| {p}% | {v['random']:.1f} | {v['response']:.1f} | {v['s_learner']:.1f} | {v['t_learner']:.1f} |")
        L.append("")

    sp = report.get("segment_profile")
    if sp:
        L += [f"## 6b. Chân dung khách được chọn (K = {sp['k_pct']}%)", "",
              "| Nhóm | Số khách | Không tặng vẫn mua | Được tặng thì mua | Tăng thêm (điểm %) | CI 95% |",
              "|---|---|---|---|---|---|"]
        def pct(v):
            return "—" if v is None else f"{100 * v:.1f}%"

        for g in sp["groups"]:
            L.append(f"| {g['label']} | {g['n']:,} | {pct(g['control_purchase_rate'])} | {pct(g['treated_purchase_rate'])} | "
                     f"{100 * g['observed_uplift']:+.1f} | [{100 * g['ci95_lower']:+.1f}; {100 * g['ci95_upper']:+.1f}] |")
        L += ["", "Feature khác biệt nhất ở nhóm Uplift chọn (trung bình; lệch chuẩn hóa so với tất cả khách):", "",
              "| Feature | TB tất cả | TB Response chọn | TB Uplift chọn | Lệch Response | Lệch Uplift |",
              "|---|---|---|---|---|---|"]
        for f in sp["features"][:8]:
            m, d = f["mean"], f["std_diff_vs_all"]
            L.append(f"| {f.get('description') or f['name']} | {m['all']:.2f} | {m['response']:.2f} | {m['uplift']:.2f} | "
                     f"{d['response']:+.2f} | {d['uplift']:+.2f} |")
        L += ["", "Đây là mô tả nhóm được chọn, không phải hiệu ứng nhân quả của từng feature.", ""]

    c = report["conclusion"]
    L += ["## 7. Kết luận", "", f"**Mức kết luận: `{c['level']}`**", "", c["text"], "", "**Giới hạn:**", ""]
    L += [f"- {x}" for x in c["limitations"]]
    L += ["", "## 8. Thời gian chạy", "", "| Chính sách | Train (giây) | Chấm 1.000 dòng (ms) | Ghi chú |",
          "|---|---|---|---|"]
    for r in report.get("runtime", []):
        L.append(f"| {NAMES[(r['method'], r['variant'])]} | {_fmt(r['train_seconds'])} | "
                 f"{_fmt(r['score_ms_per_1k_rows'])} | {r.get('notes') or ''} |")
    if report.get("runtime"):
        L += ["", f"Môi trường: {report['runtime'][0]['environment']}"]
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(L) + "\n", encoding="utf-8")
