import { describe, expect, it } from 'vitest';
import type { Allocation, AllocatedCustomer } from '../api/types';
import { analyzeAllocation } from './allocationAnalysis';

/** Dữ liệu tổng hợp, không phải khách hàng nghiên cứu. */
function sample(method: Allocation['method'] = 'uplift'): Allocation {
  const scores = [0.15, 0.05, 0, -0.05, -Number.EPSILON, Number.EPSILON, null];
  const all_customers: AllocatedCustomer[] = scores.map((score, i) => ({
    customer_id: String(i), eligible: score !== null, score, p_treated: null, p_control: null,
    rank: i === 0 ? 1 : i === 1 ? 2 : null, selected: i < 2,
    reason: score === null ? 'not_eligible' : i < 2 ? 'selected' : method === 'uplift' && score <= 0 ? 'score_not_positive' : 'below_top_k',
  }));
  return {
    allocation_id: 'test', campaign_id: 'campaign', batch_id: 'batch', status: 'draft',
    created_at: '2026-01-01T00:00:00Z', approved_at: null, method,
    variant: method === 'uplift' ? 's_learner' : null, seed: 42, model_version: 'test', feature_schema_version: 'test',
    score_type: method === 'uplift' ? 'uplift_probability_delta' : method === 'response' ? 'conversion_probability' : 'random_priority',
    mock_model: true, budget: { k: 2, k_pct: null }, k_effective: 2, total_customers: 7, eligible_customers: 6,
    selected_count: 2, stats: { average_selected_score: 0.1, min_selected_score: 0.05, max_selected_score: 0.15, positive_score_count: 3 },
    all_customers, selected_customers: [{ customer_id: '0', rank: 1, score: 0.15 }, { customer_id: '1', rank: 2, score: 0.05 }],
  };
}

describe('phân tích hiển thị phân bổ', () => {
  it('tách chính xác âm, 0 và dương, kể cả điểm sát 0', () => {
    const { histogram } = analyzeAllocation(sample(), 2);
    const sum = (sign: string) => histogram.filter((b) => b.sign === sign).reduce((s, b) => s + b.count, 0);
    expect(sum('negative')).toBe(2);
    expect(sum('zero')).toBe(1);
    expect(sum('positive')).toBe(3);
    expect(histogram.reduce((s, b) => s + b.count, 0)).toBe(6);
  });
  it('giữ đúng quy tắc uplift dương và hai nguyên nhân thiếu suất', () => {
    const a = analyzeAllocation(sample(), 8);
    expect(a.simulatedCount).toBe(3);
    expect(a.unusedCapacity).toBe(2);
    expect(a.unusedByScore).toBe(3);
    expect(a.unused).toBe(5);
    expect(a.simulatedExpected).toBeCloseTo(0.2, 10);
  });
  it('K=0 không chọn khách, không thay đổi kết quả gốc', () => {
    const original = sample();
    const snapshot = JSON.stringify(original);
    const a = analyzeAllocation(original, 0);
    expect(a.simulatedCount).toBe(0);
    expect(a.simulatedExpected).toBe(0);
    expect(a.expected).toBeCloseTo(0.2, 10);
    expect(JSON.stringify(original)).toBe(snapshot);
  });
  it('Random không áp dụng lọc uplift dương', () => {
    const original = sample('random');
    original.all_customers.forEach((c) => { if (c.score !== null) c.score = Math.abs(c.score); });
    const a = analyzeAllocation(original, 8);
    expect(a.simulatedCount).toBe(6);
    expect(a.unusedCapacity).toBe(2);
    expect(a.unusedByScore).toBe(0);
    expect(a.simulatedExpected).toBe(null);
  });
  it('đường cong có điểm K hiện tại đúng với giá trị mô phỏng', () => {
    const a = analyzeAllocation(sample(), 2);
    expect(a.curve.find((p) => p.k === 2)?.expected).toBe(a.simulatedExpected);
  });
});
