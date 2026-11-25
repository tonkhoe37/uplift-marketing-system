import hashlib

import numpy as np

from uplift import metrics as M
from uplift.bootstrap import ci95, paired_bootstrap
from uplift.models import random_priority


def test_ipw_tinh_tay():
    T = np.array([1, 1, 0, 0])
    Y = np.array([1, 0, 1, 0])
    np.testing.assert_allclose(M.ipw_contrib(T, Y, 0.5), [2, 0, -2, 0])
    np.testing.assert_allclose(M.ipw_contrib(T, Y, 0.8), [1.25, 0, -5, 0])


def test_k_lam_tron_len():
    assert M.k_from_pct(1000, 20) == 200
    assert M.k_from_pct(1001, 20) == 201
    assert M.k_from_pct(3, 10) == 1
    assert M.k_from_pct(5, 1) == 1


def test_uplift_chi_chon_score_duong():
    score = np.array([0.3, -0.1, 0.2, 0.05])
    u = np.array([1.0, 2.0, 3.0, 4.0])
    assert M.incremental_at_k(score, u, 3, positive_only=True) == (8.0, 3)
    assert M.incremental_at_k(score, u, 2, positive_only=True) == (4.0, 2)
    assert M.incremental_at_k(score, u, 4, positive_only=True) == (8.0, 3)   # chỉ 3 người score > 0
    assert M.incremental_at_k(score, u, 4, positive_only=False) == (10.0, 4)


def test_tie_break_theo_row_id():
    score = np.array([0.5, 0.5, 0.5])
    tie = np.array([5, 2, 9])
    u = np.array([10.0, 20.0, 30.0])
    assert M.incremental_at_k(score, u, 1, False, tie=tie) == (20.0, 1)


def test_qini_va_auuc():
    score = np.array([4, 3, 2, 1], dtype=float)
    u = np.array([1.0, 1.0, 0.0, -1.0])
    xs = [0, 50, 100]
    ys = M.qini_curve(score, u, xs)
    assert ys == [0.0, 2.0, 1.0]
    assert all(a < b for a, b in zip(xs, xs[1:]))
    assert abs(M.auuc(xs, ys) - (0.5 * (0 + 2) / 2 + 0.5 * (2 + 1) / 2)) < 1e-12


def test_random_expected_va_curve():
    u = np.array([1.0, 2.0, 3.0, 4.0])
    assert M.random_expected(u, 2) == 5.0
    assert M.random_qini_curve(u, [0, 50, 100]) == [0.0, 5.0, 10.0]


def test_bootstrap_ci_chua_gia_tri_diem():
    rng = np.random.default_rng(0)
    n = 5000
    T = (rng.random(n) < 0.5).astype(int)
    Y = (rng.random(n) < 0.1 + 0.1 * T).astype(int)
    u = M.ipw_contrib(T, Y, 0.5)
    score = rng.random(n)
    order = M.rank_order(score, np.arange(n))
    boot = paired_bootstrap(u, {"random": None, "p": order}, [20], 200, 1)
    k = M.k_from_pct(n, 20)
    point = float(u[order[:k]].sum())
    lo, hi = ci95(boot["p"][:, 0], point)
    assert lo <= point <= hi
    d_point = point - M.random_expected(u, k)
    dlo, dhi = ci95(boot["p"][:, 0] - boot["random"][:, 0], d_point)
    assert dlo <= d_point <= dhi


def test_cong_thuc_random_chuan():
    ref = int(hashlib.sha256("42:C001".encode()).hexdigest()[:13], 16) / 16 ** 13
    assert random_priority(42, "C001") == ref
    assert 0 <= random_priority(7, "x") < 1


def test_calibration_va_smd():
    rng = np.random.default_rng(1)
    n = 4000
    T = (rng.random(n) < 0.5).astype(int)
    Y = (rng.random(n) < 0.2).astype(int)
    bins = M.calibration_bins(rng.random(n), T, Y, np.arange(n), 10)
    assert [b["bin"] for b in bins] == list(range(1, 11))
    assert sum(b["n_treated"] + b["n_control"] for b in bins) == n
    X = rng.normal(size=(n, 3))
    assert np.all(np.abs(M.smd_per_feature(X, T)) < 0.1)
