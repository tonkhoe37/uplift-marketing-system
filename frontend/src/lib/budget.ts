import type { BudgetCurves, BudgetPolicyCurve, BudgetSplit, ResolvedVariant } from '../api/types';

/**
 * Tối ưu ngân sách — chỉ tính toán trên số liệu Model đã gửi (budget_curves), không gọi lại mô hình.
 *
 * Với mức tặng x% khách:
 *   Lợi nhuận(x) = m · I(x) − c · N(x) − d · P(x)
 *   I = số khách mua tăng thêm, N = số suất, P = số khách mua của nhóm được chọn khi can thiệp (đều đo trên dữ liệu thí nghiệm).
 *   m = lợi nhuận đóng góp mỗi khách mua (trước giảm giá), c = chi phí gửi mỗi suất, d = chi phí giảm giá bình quân giả định mỗi khách mua được can thiệp.
 * Lợi nhuận tuyến tính theo (I, N, P); CI 95% xấp xỉ chuẩn từ ma trận hiệp phương sai bootstrap.
 * scale = quy mô áp dụng / số khách của tập đo (giả định tập áp dụng giống tập đo).
 */
export interface BudgetParams {
  margin: number; // m
  contactCost: number; // c
  discount: number; // d
  scale: number;
}

export interface ProfitPoint {
  pct: number;
  offers: number;
  incremental: number;
  purchases: number;
  profit: number;
  sd: number;
}

const Z = 1.959964;

export function policyKey(p: { method: string; variant: string | null }): string {
  return p.variant ? p.variant : p.method;
}

export function findPolicy(split: BudgetSplit | undefined, key: string): BudgetPolicyCurve | undefined {
  return split?.policies.find((p) => policyKey(p) === key);
}

/** Variance of mI - cN - dP; legacy reports only support c = 0. */
function sdOf(p: BudgetParams, vi: number, vp: number, cov: number, vn?: number, cin?: number, cpn?: number): number {
  const { margin: m, discount: d, contactCost: c } = p;
  if (c !== 0 && [vn, cin, cpn].some(v => v === undefined || !Number.isFinite(v))) return NaN;
  const variance = m*m*vi + d*d*vp - 2*m*d*cov + c*c*(vn ?? 0) - 2*m*c*(cin ?? 0) + 2*c*d*(cpn ?? 0);
  return Math.sqrt(Math.max(0, variance));
}

/** Lợi nhuận và sai số chuẩn tại mọi mức K của một chính sách. */
export function profitSeries(curve: BudgetPolicyCurve, grid: number[], p: BudgetParams): ProfitPoint[] {
  return grid.map((pct, i) => {
    const offers = curve.n_offers[i] * p.scale;
    const incremental = curve.incremental[i] * p.scale;
    const purchases = curve.treated_purchases[i] * p.scale;
    const profit = p.margin * incremental - p.contactCost * offers - p.discount * purchases;
    const sd = p.scale * sdOf(p, curve.var_incremental[i], curve.var_treated_purchases[i], curve.cov_incremental_purchases[i], curve.var_offers?.[i], curve.cov_incremental_offers?.[i], curve.cov_purchases_offers?.[i]);
    return { pct, offers, incremental, purchases, profit, sd };
  });
}

/** Chênh lệch lợi nhuận so với Response tại cùng mức K (dùng phương sai của chênh lệch, đã tính ghép cặp). */
export function deltaVsResponse(curve: BudgetPolicyCurve, response: BudgetPolicyCurve, grid: number[], p: BudgetParams, i: number) {
  const a = profitSeries(curve, grid, p)[i];
  const b = profitSeries(response, grid, p)[i];
  const value = a.profit - b.profit;
  const sd = curve.d_var_incremental && curve.d_var_treated_purchases && curve.d_cov
    ? p.scale * sdOf(p, curve.d_var_incremental[i], curve.d_var_treated_purchases[i], curve.d_cov[i], curve.d_var_offers?.[i], curve.d_cov_incremental_offers?.[i], curve.d_cov_purchases_offers?.[i])
    : NaN;
  return { value, lower: value - Z * sd, upper: value + Z * sd, sd, probPositive: sd === 0 ? (value > 0 ? 1 : value < 0 ? 0 : 0.5) : normalCdf(value / sd) };
}

/** Chỉ số K cho lợi nhuận cao nhất (hòa thì lấy K nhỏ hơn). K = 0 (không tặng) luôn là một lựa chọn. */
export function bestIndex(series: ProfitPoint[]): number {
  let best = 0;
  for (let i = 1; i < series.length; i++) if (series[i].profit > series[best].profit + 1e-9) best = i;
  return best;
}

/**
 * Chọn mức tặng trên VALIDATION theo quy tắc một sai số chuẩn (one-standard-error rule, Breiman và cs., 1984):
 * lấy mức tặng NHỎ NHẤT (kể cả 0) có lợi nhuận không kém mức tốt nhất quá một sai số chuẩn của mức tốt nhất.
 * Đường lợi nhuận đo trên mẫu hữu hạn nên có răng cưa; chọn đúng đỉnh dễ bị nhiễu kéo đi xa,
 * còn quy tắc này cho đề xuất ổn định và tiết kiệm hơn mà lợi nhuận gần như không đổi.
 * Trả 0 (không tặng) nếu mọi mức tặng đều không có lời.
 */
export function chooseIndexOneSE(series: ProfitPoint[]): number {
  const b = bestIndex(series);
  if (b === 0) return 0;
  if (!Number.isFinite(series[b].sd)) return -1;
  const threshold = series[b].profit - series[b].sd;
  for (let i = 0; i <= b; i++) if (series[i].profit >= threshold) return i;
  return b;
}

/** Có sẵn số tiền B: mức K lớn nhất mà tổng chi (gửi + giảm giá) không vượt B. */
export function indexWithinBudget(series: ProfitPoint[], p: BudgetParams, budget: number): number {
  let best = 0;
  series.forEach((s, i) => {
    const spend = p.contactCost * s.offers + p.discount * s.purchases;
    if (spend <= budget + 1e-9 && s.offers > series[best].offers + 1e-9) best = i;
  });
  return best;
}

/** Cần thêm ít nhất Y khách mua: mức K nhỏ nhất đạt được; -1 nếu không đạt ở mức nào. */
export function indexForTarget(series: ProfitPoint[], target: number): number {
  return series.findIndex((s) => s.incremental >= target);
}

export function spendOf(s: ProfitPoint, p: BudgetParams): number {
  return p.contactCost * s.offers + p.discount * s.purchases;
}

/** Φ(x) xấp xỉ (Abramowitz–Stegun 7.1.26), đủ chính xác để hiển thị xác suất. */
export function normalCdf(x: number): number {
  if (!Number.isFinite(x)) return x > 0 ? 1 : x < 0 ? 0 : NaN;
  const t = 1 / (1 + 0.3275911 * Math.abs(x) / Math.SQRT2);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-(x * x) / 2);
  return x >= 0 ? 0.5 * (1 + y) : 0.5 * (1 - y);
}

export const CI_Z = Z;

/** Các chính sách có trong đường ngân sách, theo thứ tự hiển thị. */
export function policyKeys(curves: BudgetCurves): string[] {
  const keys = (curves.splits.test ?? curves.splits.validation)?.policies.map(policyKey) ?? [];
  const order = ['random', 'response', 's_learner', 't_learner'];
  return order.filter((k) => keys.includes(k));
}

export function isUpliftKey(k: string): k is ResolvedVariant {
  return k === 's_learner' || k === 't_learner';
}
