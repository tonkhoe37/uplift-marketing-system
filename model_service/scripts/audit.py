#!/usr/bin/env python3
"""Bước 0 — Kiểm tra dữ liệu. Ghi kết quả vào research/data_audit.md.

    python scripts/audit.py [--config config.yaml]
"""
from __future__ import annotations

import numpy as np
import pandas as pd

from _common import get_config, log, md_table, parser
from uplift import metrics as M
from uplift.data import load_raw


def pct(x: float) -> str:
    return f"{100 * x:.3f}%"


def main(argv=None):
    args = parser(__doc__).parse_args(argv)
    cfg = get_config(args)
    path = cfg.data_path
    if path.suffix == ".parquet":
        import pyarrow.parquet as pq
        all_cols = list(pq.read_schema(path).names)     # chỉ đọc schema, không nạp dữ liệu
    else:
        all_cols = list(pd.read_csv(path, nrows=0).columns)
    missing_cols = [c for c in cfg.features + [cfg.treatment_col, cfg.outcome_col] if c not in all_cols]
    if missing_cols:
        raise SystemExit(f"Thiếu cột bắt buộc trong dữ liệu: {missing_cols}. Kiểm tra lại config.")

    df = load_raw(cfg, [c for c in all_cols if c in cfg.features or c in
                        {cfg.treatment_col, cfg.outcome_col, cfg.secondary_outcome_col, "exposure"}])
    n = len(df)
    t_col, y_col, y2_col = cfg.treatment_col, cfg.outcome_col, cfg.secondary_outcome_col
    tv = cfg["treatment"]["treatment_value"]
    T = (df[t_col].to_numpy() == tv).astype(np.int8)
    Y = df[y_col].to_numpy().astype(np.int8)

    lines = [f"# Kiểm tra dữ liệu — {cfg['dataset']['name']}", ""]
    if cfg.mock:
        lines += ["> **DỮ LIỆU GIẢ (mock = true). Không dùng cho báo cáo.**", ""]
    lines += ["## 1. Tổng quan", "",
              f"- File: `{path.relative_to(path.parents[2]) if len(path.parents) > 2 else path}`",
              f"- Số dòng: **{n:,}**",
              f"- Các cột: {', '.join(all_cols)}",
              f"- Feature dùng cho mô hình ({len(cfg.features)}): {', '.join(cfg.features)}",
              f"- Cột không được dùng làm feature: {', '.join(cfg['columns']['never_features'])}", ""]

    # giá trị treatment
    vals = sorted(pd.unique(df[t_col]).tolist())
    lines += ["## 2. Treatment / control", "",
              f"- Các giá trị trong cột `{t_col}`: {vals}",
              f"- Treatment = `{tv}`, control = `{cfg['treatment']['control_value']}`. Căn cứ: {cfg['treatment']['source']}",
              f"- Đã xác minh: **{cfg['treatment']['verified']}**", ""]

    # bảng theo nhóm
    rows = []
    for name, m in (("Treatment (T=1)", T == 1), ("Control (T=0)", T == 0), ("Tất cả", np.ones(n, bool))):
        r = {"Nhóm": name, "Số dòng": f"{int(m.sum()):,}", "Tỷ trọng": pct(m.mean()), y_col: pct(Y[m].mean())}
        if y2_col and y2_col in df.columns:
            r[y2_col] = pct(df[y2_col].to_numpy()[m].mean())
        rows.append(r)
    lines += ["## 3. Thống kê theo nhóm", "", md_table(pd.DataFrame(rows)), ""]

    e = float(T.mean())
    ate, lo, hi = M.diff_in_means_ci(T, Y)
    lines += ["## 4. Propensity và hiệu ứng trung bình", "",
              f"- Propensity e = P(T=1) = **{e:.4f}** (hằng số, vì dữ liệu RCT)",
              f"- ATE ({y_col}) = {ate:.6f} (CI95 [{lo:.6f}, {hi:.6f}]); tương đối = "
              f"{(ate / max(Y[T == 0].mean(), 1e-12)) * 100:.1f}% so với control"]
    if y2_col and y2_col in df.columns:
        a2 = M.diff_in_means_ci(T, df[y2_col].to_numpy().astype(np.int8))
        lines.append(f"- ATE ({y2_col}) = {a2[0]:.6f} (CI95 [{a2[1]:.6f}, {a2[2]:.6f}])")
    if "exposure" in df.columns:
        lines.append(f"- `exposure` (đã thực sự thấy quảng cáo) trong nhóm treatment: "
                     f"{pct(df['exposure'].to_numpy()[T == 1].mean())}. Cột này **không** được gán ngẫu nhiên, "
                     "nên không dùng làm treatment.")
    lines.append("")

    # thiếu dữ liệu và cân bằng
    X = df[cfg.features].to_numpy(dtype=np.float32)
    miss = np.isnan(X).mean(axis=0)
    smd = M.smd_per_feature(X, T)
    tab = pd.DataFrame({"feature": cfg.features, "tỷ lệ thiếu": [pct(v) for v in miss],
                        "mean": [f"{v:.4f}" for v in np.nanmean(X.astype(np.float64), axis=0)],
                        "std": [f"{v:.4f}" for v in np.nanstd(X.astype(np.float64), axis=0)],
                        "SMD (T vs C)": smd.round(4)})
    lines += ["## 5. Feature: thiếu dữ liệu và cân bằng T/C", "", md_table(tab), "",
              f"- max |SMD| = **{np.nanmax(np.abs(smd)):.4f}** "
              f"({'đạt' if np.nanmax(np.abs(smd)) < 0.1 else 'KHÔNG đạt'} ngưỡng < 0,1)",
              f"- Số feature có |SMD| > 0,1: {int((np.abs(smd) > 0.1).sum())}", ""]

    # rò rỉ: tương quan feature - outcome
    corr = [abs(np.corrcoef(np.nan_to_num(X[:, j]), Y)[0, 1]) if X[:, j].std() > 0 else 0 for j in range(X.shape[1])]
    lines += ["## 6. Kiểm tra rò rỉ dữ liệu", "",
              "- Các cột treatment / outcome / exposure không nằm trong danh sách feature.",
              f"- |tương quan| lớn nhất giữa một feature và {y_col}: {max(corr):.4f} "
              f"({cfg.features[int(np.argmax(corr))]}). Giá trị gần 1 mới đáng nghi ngờ.", ""]

    lines += ["## 7. Kế hoạch tiếp theo", "",
              f"- Chia dữ liệu: test {int(cfg['split']['test_frac'] * 100)}%, validation "
              f"{int(cfg['split']['val_frac'] * 100)}% phần còn lại, phân tầng theo (T, Y), seed {cfg['split']['seed']}.",
              f"- Lấy mẫu train tối đa {cfg['split']['max_train_rows']:,} dòng nếu lớn hơn; không lấy mẫu test.",
              f"- Outcome chính: `{y_col}`; outcome phụ (chỉ phân tích thêm): `{y2_col}`.", ""]

    out = cfg.research_dir / "data_audit.md"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text("\n".join(lines), encoding="utf-8")
    log("\n".join(lines[:40]))
    log(f"\nĐã ghi {out}")


if __name__ == "__main__":
    main()
