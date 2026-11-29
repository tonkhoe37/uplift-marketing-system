import type { Allocation, Reason } from '../api/types';
/** Aggregate stored predictions only. Never modifies a saved allocation or re-estimates causal effects. */
export function analyzeAllocation(a: Allocation, k: number) {
  const reasons: Record<Reason, number> = { selected: 0, below_top_k: 0, score_not_positive: 0, not_eligible: 0 };
  const counts = new Array<number>(40).fill(0);
  let zeros = 0;
  const eligible = a.all_customers.filter((c) => c.eligible && c.score !== null);
  for (const c of a.all_customers) reasons[c.reason]++;
  if (a.method === 'uplift')
    for (const c of eligible) {
      if (c.score === 0) {
        zeros++;
        continue;
      }
      const i = Math.max(0, Math.min(39, Math.floor(c.score! * 20) + 20));
      counts[i]++;
    }
  // Chỉ giữ khoảng có dữ liệu (thêm 1 ô mỗi bên) để cột không dồn vào giữa trục -100..100.
  const used = counts.map((c, i) => (c > 0 ? i : -1)).filter((i) => i >= 0);
  const lo = used.length ? Math.max(0, used[0] - 1) : 19,
    hi = used.length ? Math.min(39, used[used.length - 1] + 1) : 20;
  const histogram = counts.slice(lo, hi + 1).map((count, j) => {
    const i = lo + j;
    return {
      label: i === 20 ? '>0…<5' : i === 39 ? '95…100' : `${i * 5 - 100}…<${i * 5 - 95}`,
      count,
      sign: i < 20 ? 'negative' : 'positive',
    };
  });
  if (zeros > 0 || (lo <= 19 && hi >= 20)) {
    const index = histogram.findIndex((b) => b.sign === 'positive');
    histogram.splice(index < 0 ? histogram.length : index, 0, { label: '0', count: zeros, sign: 'zero' });
  }
  const scores = eligible
    .map((c) => c.score!)
    .filter((s) => a.method !== 'uplift' || s > 0)
    .sort((x, y) => y - x);
  const chosen = scores.slice(0, Math.max(0, Math.floor(k)));
  const unusedCapacity = Math.max(0, k - a.eligible_customers);
  const unusedByScore = Math.max(0, Math.min(k, a.eligible_customers) - chosen.length);
  let total = 0;
  const curve = [{ k: 0, expected: 0 }];
  const max = Math.max(1, a.eligible_customers, k);
  for (let i = 1; i <= scores.length; i++) {
    total += scores[i - 1];
    if (i === scores.length || i === k || i % Math.max(1, Math.ceil(max / 100)) === 0) {
      curve.push({ k: i, expected: total });
    }
  }
  if (k > scores.length && k < max) curve.push({ k, expected: total });
  if (max > scores.length) curve.push({ k: max, expected: total });
  return {
    reasons,
    histogram,
    unusedCapacity,
    unusedByScore,
    curve,
    simulatedAverage: chosen.length ? chosen.reduce((x, y) => x + y, 0) / chosen.length : null,
    simulatedCutoff: chosen.length ? chosen[chosen.length - 1] : null,
    expected: a.method === 'uplift' ? a.selected_customers.reduce((sum, c) => sum + c.score, 0) : null,
    simulatedCount: chosen.length,
    unused: Math.max(0, k - chosen.length),
    simulatedExpected: a.method === 'uplift' ? chosen.reduce((x, y) => x + y, 0) : null,
  };
}
