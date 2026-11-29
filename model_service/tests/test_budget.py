"""Kiểm chứng phần đường ngân sách (uplift/budget.py).

1. Khớp với cách tính chính: incremental tại K bằng Incremental@K của uplift/metrics.py.
2. Trường hợp hiển nhiên: Random tuyến tính; tặng 100% thì Response = Random; Uplift dừng khi hết khách score > 0.
3. Dữ liệu giả biết trước đáp án: CI (xấp xỉ chuẩn từ var bootstrap) chứa giá trị thật khoảng 95% số lần.
"""
import numpy as np

from uplift import budget as B
from uplift import metrics as M

GRID = list(range(0, 101, 10))


def _data(n=4000, seed=0):
    rng = np.random.default_rng(seed)
    x = rng.random(n)
    tau = 0.15 * x - 0.03                     # uplift thật của từng khách
    p0 = 0.3 + 0.2 * rng.random(n)
    T = (rng.random(n) < 0.5).astype(np.int8)
    Y = (rng.random(n) < p0 + T * tau).astype(np.int8)
    score = tau + rng.normal(0, 0.03, n)      # mô hình "khá tốt"
    return x, tau, p0, T, Y, score


def _orders(score, resp_score):
    tie = np.arange(len(score))
    o_u = M.rank_order(score, tie)
    return {"random": None, "response": M.rank_order(resp_score, tie), "uplift": o_u[score[o_u] > 0]}


def test_matches_main_metric_and_obvious_cases():
    x, tau, p0, T, Y, score = _data()
    e = T.mean()
    orders = _orders(score, p0)
    c = B.budget_curves(T, Y, e, orders, GRID, n_boot=50, seed=1)
    u = M.ipw_contrib(T, Y, e)
    n = len(T)
    for j, pct in enumerate(GRID):
        if pct == 0:
            assert c["uplift"]["incremental"][j] == 0 and c["uplift"]["n_offers"][j] == 0
            continue
        k = M.k_from_pct(n, pct)
        inc_u, sel_u = M.incremental_at_k(score, u, k, True, order=M.rank_order(score, np.arange(n)))
        assert np.isclose(c["uplift"]["incremental"][j], inc_u)
        assert c["uplift"]["n_offers"][j] == sel_u
        assert np.isclose(c["random"]["incremental"][j], M.random_expected(u, k))
    # Random tuyến tính theo số suất
    ri = np.array(c["random"]["incremental"])
    rn = np.array(c["random"]["n_offers"])
    assert np.allclose(ri[1:] / rn[1:], ri[-1] / rn[-1])
    # tặng 100%: Response = Random (cùng tặng tất cả)
    assert np.isclose(c["response"]["incremental"][-1], c["random"]["incremental"][-1])
    assert np.isclose(c["response"]["treated_purchases"][-1], c["random"]["treated_purchases"][-1])
    # Uplift không phát quá số khách score > 0
    assert max(c["uplift"]["n_offers"]) == len(orders["uplift"]) < n
    # phương sai dương, có phần chênh lệch so với Response
    assert all(v > 0 for v in c["uplift"]["var_incremental"][1:])
    assert "d_var_incremental" in c["uplift"] and "d_var_incremental" not in c["response"]


def test_ci_coverage_against_known_truth():
    """Lặp 60 lần thí nghiệm giả: CI 95% của lợi nhuận phải chứa lợi nhuận THẬT (từ tau thật) khoảng 95%."""
    m, cst, d = 300.0, 10.0, 20.0
    j = GRID.index(30)
    hits = 0
    reps = 60
    for r in range(reps):
        x, tau, p0, T, Y, score = _data(n=3000, seed=100 + r)
        e = 0.5                                         # xác suất được tặng thật theo thiết kế
        orders = {"uplift": _orders(score, p0)["uplift"]}
        c = B.budget_curves(T, Y, e, orders, GRID, n_boot=200, seed=r)["uplift"]
        k = int(c["n_offers"][j])
        sel = orders["uplift"][:k]
        true_inc = tau[sel].sum()                        # lượt mua tăng thêm kỳ vọng thật
        true_purch = (p0[sel] + tau[sel]).sum()          # số đơn kỳ vọng thật khi được tặng
        true_profit = m * true_inc - cst * k - d * true_purch
        est = m * c["incremental"][j] - cst * k - d * c["treated_purchases"][j]
        sd = np.sqrt(m**2 * c["var_incremental"][j] + d**2 * c["var_treated_purchases"][j]
                     - 2 * m * d * c["cov_incremental_purchases"][j] + cst**2 * c["var_offers"][j]
                     - 2*m*cst*c["cov_incremental_offers"][j] + 2*cst*d*c["cov_purchases_offers"][j])
        hits += abs(est - true_profit) <= 1.96 * sd
    assert 0.85 <= hits / reps <= 1.0, hits


def test_hajek_close_to_truth_and_less_noisy():
    x, tau, p0, T, Y, score = _data(n=6000, seed=3)
    orders = _orders(score, p0)
    sel = {"response": orders["response"], "uplift": orders["uplift"]}
    rows = B.hajek_rows(T, Y, sel, len(T), [20], n_boot=200, seed=2)
    k = M.k_from_pct(len(T), 20)
    true_u = tau[orders["uplift"][:k]].sum()
    v, lo, hi, dv, dlo, dhi = rows["uplift"][0]
    assert lo <= true_u <= hi
    assert dv is not None and dlo <= dv <= dhi
    assert rows["response"][0][3] is None


def test_empty_positive_and_zero_bootstrap():
    T = np.array([1]); Y = np.array([1]); empty = np.array([], dtype=int)
    c = B.budget_curves(T,Y,.5,{"random":None,"response":np.array([0]),"uplift":empty},[0,100],100,1)
    assert c["uplift"]["n_offers"] == [0,0]
    assert c["uplift"]["var_offers"] == [0,0]
    assert all(np.isfinite(c["random"][k]).all() for k in ("var_incremental","var_offers","d_var_offers"))
    rows=B.hajek_rows(T,Y,{"response":np.array([0]),"uplift":empty},1,[0,100],100,1)
    assert rows["uplift"][1][:3] == (0.,0.,0.)
    assert rows["response"][0][:3] == (0.,0.,0.)
    assert np.isnan(rows["response"][1][0])


def test_profit_covariance_matches_paired_replicates():
    T=np.array([1,0,1,0]); Y=np.array([1,1,0,1]); orders={"response":np.array([0,1,2,3]),"uplift":np.array([1,0])}
    c=B.budget_curves(T,Y,.5,orders,[0,100],200,42)
    rng=np.random.default_rng(42); vals=[]; diffs=[]
    for _ in range(200):
        w=rng.poisson(1,size=4); profits=[]
        for o in (orders["uplift"],orders["response"]):
            n=w[o].sum(); i=(w[o]*M.ipw_contrib(T,Y,.5)[o]).sum(); p=(w[o]*T[o]*Y[o]/.5).sum()
            profits.append(10*i-3*n-2*p)
        vals.append(profits[0]); diffs.append(profits[0]-profits[1])
    r=c["uplift"]
    v=100*r["var_incremental"][1]+9*r["var_offers"][1]+4*r["var_treated_purchases"][1]-40*r["cov_incremental_purchases"][1]-60*r["cov_incremental_offers"][1]+12*r["cov_purchases_offers"][1]
    dv=100*r["d_var_incremental"][1]+9*r["d_var_offers"][1]+4*r["d_var_treated_purchases"][1]-40*r["d_cov"][1]-60*r["d_cov_incremental_offers"][1]+12*r["d_cov_purchases_offers"][1]
    assert np.isclose(v,np.var(vals,ddof=1))
    assert np.isclose(dv,np.var(diffs,ddof=1))
