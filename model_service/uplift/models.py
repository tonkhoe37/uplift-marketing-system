"""Bốn cách chấm điểm: Random, Response, S-Learner, T-Learner.

Mọi scorer (trừ Random) có cùng giao diện:
    fit(X, T, Y)                     -> self
    predict(X) -> (score, p_treated, p_control)   # p_* là None với Response
"""
from __future__ import annotations

import hashlib
import itertools
import time

import numpy as np
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.linear_model import LogisticRegression

from .features import make_preprocessor


# ----------------------------------------------------------------- Random
def random_priority(seed: int, customer_id: str) -> float:
    """CÔNG THỨC CHUẨN (dùng chung toàn hệ thống):
    sha256(f"{seed}:{customer_id}") -> 13 ký tự hex đầu -> int / 16**13, thuộc [0, 1)."""
    h = hashlib.sha256(f"{seed}:{customer_id}".encode("utf-8")).hexdigest()
    return int(h[:13], 16) / float(16 ** 13)


def random_scores(ids: list[str], seed: int) -> np.ndarray:
    return np.fromiter((random_priority(seed, i) for i in ids), dtype=np.float64, count=len(ids))


# ----------------------------------------------------------------- mô hình nền
def make_classifier(base: str, params: dict, random_state: int):
    if base == "lr":
        return LogisticRegression(C=params["C"], max_iter=1000)
    if base == "hgb":
        return HistGradientBoostingClassifier(
            learning_rate=params["learning_rate"], max_leaf_nodes=params["max_leaf_nodes"],
            max_iter=params["max_iter"], early_stopping=True, validation_fraction=0.1,
            random_state=random_state)
    raise ValueError(f"Mô hình nền không hợp lệ: {base}")


def param_grid(cfg_models: dict) -> list[tuple[str, dict]]:
    grid = [("lr", {"C": c}) for c in cfg_models["lr_C"]]
    for lr, leaves in itertools.product(cfg_models["hgb_learning_rate"], cfg_models["hgb_max_leaf_nodes"]):
        grid.append(("hgb", {"learning_rate": lr, "max_leaf_nodes": leaves,
                             "max_iter": cfg_models["hgb_max_iter"]}))
    return grid


def _proba(clf, Z: np.ndarray) -> np.ndarray:
    return clf.predict_proba(Z)[:, 1].astype(np.float64)


class _Base:
    policy: str = ""
    variant: str | None = None

    def __init__(self, base: str, params: dict, random_state: int = 2026):
        self.base, self.params, self.random_state = base, dict(params), random_state
        self.train_seconds: float | None = None

    def describe(self) -> dict:
        return {"policy": self.policy, "variant": self.variant, "base": self.base, "params": self.params}


class ResponseModel(_Base):
    """P(Y=1 | X) học trên nhóm T=1 (= khả năng mua khi được can thiệp)."""
    policy = "response"

    def fit(self, X, T, Y):
        t0 = time.perf_counter()
        m = T == 1
        self.pre = make_preprocessor(self.base).fit(X[m])
        self.clf = make_classifier(self.base, self.params, self.random_state).fit(self.pre.transform(X[m]), Y[m])
        self.train_seconds = time.perf_counter() - t0
        return self

    def predict(self, X):
        return _proba(self.clf, self.pre.transform(X)), None, None


class TLearner(_Base):
    """Hai mô hình riêng cho T=1 và T=0; score = p1 - p0."""
    policy, variant = "uplift", "t_learner"

    def fit(self, X, T, Y):
        t0 = time.perf_counter()
        self.pre = make_preprocessor(self.base).fit(X)
        Xp = self.pre.transform(X)
        self.clf1 = make_classifier(self.base, self.params, self.random_state).fit(Xp[T == 1], Y[T == 1])
        self.clf0 = make_classifier(self.base, self.params, self.random_state).fit(Xp[T == 0], Y[T == 0])
        self.train_seconds = time.perf_counter() - t0
        return self

    def predict(self, X):
        Xp = self.pre.transform(X)
        p1, p0 = _proba(self.clf1, Xp), _proba(self.clf0, Xp)
        return p1 - p0, p1, p0


class SLearner(_Base):
    """Một mô hình trên (X, T); với LR thêm tương tác T·X. score = f(X,1) - f(X,0)."""
    policy, variant = "uplift", "s_learner"

    def _augment(self, Xp: np.ndarray, t: np.ndarray) -> np.ndarray:
        tcol = t.reshape(-1, 1).astype(np.float32)
        parts = [Xp, tcol]
        if self.base == "lr":
            parts.append(Xp * tcol)
        return np.hstack(parts)

    def fit(self, X, T, Y):
        t0 = time.perf_counter()
        self.pre = make_preprocessor(self.base).fit(X)
        Xp = self.pre.transform(X).astype(np.float32)
        self.clf = make_classifier(self.base, self.params, self.random_state).fit(self._augment(Xp, T), Y)
        self.train_seconds = time.perf_counter() - t0
        return self

    def predict(self, X):
        Xp = self.pre.transform(X).astype(np.float32)
        n = len(Xp)
        p1 = _proba(self.clf, self._augment(Xp, np.ones(n)))
        p0 = _proba(self.clf, self._augment(Xp, np.zeros(n)))
        return p1 - p0, p1, p0


MODEL_CLASSES = {"response": ResponseModel, "s_learner": SLearner, "t_learner": TLearner}
