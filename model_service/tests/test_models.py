import numpy as np

from conftest import FEATURES
from uplift.data import xty


def test_mo_hinh_tra_dung_khoang(small_data, trained):
    X, _, _ = xty(small_data.head(500), FEATURES)
    s, p1, p0 = trained["response"].predict(X)
    assert p1 is None and p0 is None
    assert np.all((s >= 0) & (s <= 1))
    for key in ("s_learner", "t_learner"):
        s, p1, p0 = trained[key].predict(X)
        assert np.all((s >= -1) & (s <= 1)) and np.all(np.isfinite(s))
        np.testing.assert_allclose(s, p1 - p0, atol=1e-12)


def test_null_duoc_impute(trained):
    X = np.full((3, len(FEATURES)), np.nan, dtype=np.float32)
    for m in trained.values():
        assert np.all(np.isfinite(m.predict(X)[0]))


def test_uplift_hoc_duoc_huong_hieu_ung(small_data, trained):
    # dữ liệu test: hiệu ứng tăng theo f3 -> điểm uplift phải tương quan dương với f3
    X, _, _ = xty(small_data, FEATURES)
    s = trained["t_learner"].predict(X)[0]
    assert np.corrcoef(s, X[:, 3])[0, 1] > 0.3
