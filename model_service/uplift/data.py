"""Đọc dữ liệu, tạo T/Y, chia train/validation/test.

Quy ước trong toàn bộ pipeline, mỗi tập là DataFrame gồm:
    row_id   : int64, vị trí dòng trong file gốc (dùng làm khóa tie-break ổn định)
    <features> : float32
    T        : int8 (1 = treatment, 0 = control)
    Y        : int8 (outcome chính)
    Y2       : int8 (outcome phụ, nếu có)
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pandas as pd

from .config import Config


def load_raw(cfg: Config, columns: list[str] | None = None) -> pd.DataFrame:
    """Đọc file dữ liệu gốc (parquet hoặc csv), chỉ lấy các cột cần thiết."""
    path = cfg.data_path
    if not path.exists():
        raise FileNotFoundError(
            f"Không tìm thấy dữ liệu: {path}\n"
            "  - Dữ liệu thật: chạy  python scripts/download_criteo.py\n"
            "  - Dữ liệu giả : chạy  python scripts/make_synthetic.py  và dùng --config config.synthetic.yaml")
    cols = columns or _needed_columns(cfg)
    if path.suffix == ".parquet":
        df = pd.read_parquet(path, columns=cols)
    else:
        df = pd.read_csv(path, usecols=cols)
    return df


def _needed_columns(cfg: Config) -> list[str]:
    cols = cfg.features + [cfg.treatment_col, cfg.outcome_col]
    if cfg.secondary_outcome_col:
        cols.append(cfg.secondary_outcome_col)
    return cols


def to_model_frame(cfg: Config, df: pd.DataFrame) -> pd.DataFrame:
    """Chuẩn hóa: feature float32, T/Y int8, thêm row_id."""
    tv, cv = cfg["treatment"]["treatment_value"], cfg["treatment"]["control_value"]
    t_raw = df[cfg.treatment_col]
    unknown = set(pd.unique(t_raw)) - {tv, cv}
    if unknown:
        raise ValueError(f"Cột treatment có giá trị lạ {sorted(unknown)} (chỉ chấp nhận {tv} và {cv})")
    out = pd.DataFrame({"row_id": np.arange(len(df), dtype=np.int64)})
    for f in cfg.features:
        out[f] = df[f].astype(np.float32).to_numpy()
    out["T"] = (t_raw.to_numpy() == tv).astype(np.int8)
    out["Y"] = df[cfg.outcome_col].astype(np.int8).to_numpy()
    if cfg.secondary_outcome_col and cfg.secondary_outcome_col in df.columns:
        out["Y2"] = df[cfg.secondary_outcome_col].astype(np.int8).to_numpy()
    return out


def stratified_split(df: pd.DataFrame, frac: float, seed: int) -> tuple[pd.DataFrame, pd.DataFrame]:
    """Tách df thành (phần còn lại, phần frac), phân tầng theo (T, Y)."""
    rng = np.random.default_rng(seed)
    strata = (df["T"].to_numpy().astype(np.int64) * 2 + df["Y"].to_numpy())
    take = np.zeros(len(df), dtype=bool)
    for s in np.unique(strata):
        idx = np.flatnonzero(strata == s)
        n_take = int(round(len(idx) * frac))
        take[rng.choice(idx, size=n_take, replace=False)] = True
    return df.loc[~take].reset_index(drop=True), df.loc[take].reset_index(drop=True)


def stratified_sample(df: pd.DataFrame, n: int, seed: int) -> pd.DataFrame:
    if len(df) <= n:
        return df
    _, sample = stratified_split(df, n / len(df), seed)
    return sample


def split_all(cfg: Config, df: pd.DataFrame) -> dict[str, pd.DataFrame]:
    sp = cfg["split"]
    rest, test = stratified_split(df, sp["test_frac"], sp["seed"])
    train, val = stratified_split(rest, sp["val_frac"], sp["seed"] + 1)
    train = stratified_sample(train, sp["max_train_rows"], sp["seed"] + 2)
    return {"train": train, "val": val, "test": test}


def propensity(train: pd.DataFrame) -> float:
    return float(train["T"].mean())


def save_splits(cfg: Config, splits: dict[str, pd.DataFrame], meta: dict) -> None:
    d = cfg.processed_dir
    d.mkdir(parents=True, exist_ok=True)
    for name, part in splits.items():
        part.to_parquet(d / f"{name}.parquet", index=False)
    cfg.artifacts_dir.mkdir(parents=True, exist_ok=True)
    (cfg.artifacts_dir / "split_meta.json").write_text(json.dumps(meta, indent=2, ensure_ascii=False),
                                                       encoding="utf-8")


def load_split(cfg: Config, name: str) -> pd.DataFrame:
    p = cfg.processed_dir / f"{name}.parquet"
    if not p.exists():
        raise FileNotFoundError(f"Chưa có {p}. Chạy  python scripts/prepare.py  trước.")
    return pd.read_parquet(p)


def load_split_meta(cfg: Config) -> dict:
    p = cfg.artifacts_dir / "split_meta.json"
    if not p.exists():
        raise FileNotFoundError("Chưa có artifacts/split_meta.json. Chạy  python scripts/prepare.py  trước.")
    return json.loads(p.read_text(encoding="utf-8"))


def xty(df: pd.DataFrame, features: list[str]) -> tuple[np.ndarray, np.ndarray, np.ndarray]:
    return (df[features].to_numpy(dtype=np.float32), df["T"].to_numpy(dtype=np.int8),
            df["Y"].to_numpy(dtype=np.int8))


def make_ids(row_ids: np.ndarray) -> list[str]:
    """ID dạng chuỗi cố định độ dài -> thứ tự chuỗi trùng thứ tự số (dùng cho tie-break nhất quán)."""
    return [f"R{int(r):010d}" for r in row_ids]
