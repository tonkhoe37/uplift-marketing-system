import { describe, expect, it } from 'vitest';
import type { Allocation, AppConfig } from '../api/types';
import allocationExample from './fixtures/allocation_response.json';
import batchRequest from './fixtures/candidate_batch_request.json';
import configExample from './fixtures/config.json';
import modelInfo from './fixtures/model_info.json';
import predictResponse from './fixtures/predict_response.json';
import {
  buildAllocation,
  buildConfig,
  compareCodePoint,
  computeKEffective,
  exportCsv,
  MockHttpError,
  parseAllocationRequest,
  validateBatchRequest,
  validateBudget,
  type ModelInfoLike,
  type ModelScore,
  type StoredBatch,
} from './backend';
import { randomScore } from './model';

const info = modelInfo as unknown as ModelInfoLike;

function batchOf(ids: string[], eligible: boolean[] = ids.map(() => true)): StoredBatch {
  return {
    batch_id: 'bat_test',
    name: 'test',
    feature_schema_version: info.feature_schema_version,
    total_customers: ids.length,
    eligible_customers: eligible.filter(Boolean).length,
    created_at: '2026-11-20T00:00:00Z',
    customers: ids.map((id, i) => ({ customer_id: id, eligible: eligible[i], features: {} })),
  };
}

function allocate(method: 'random' | 'response' | 'uplift', batch: StoredBatch, scores: ModelScore[], budget = { k: 2, k_pct: null as number | null }) {
  const request = parseAllocationRequest({ campaign_id: 'cmp', batch_id: batch.batch_id, method, budget }, info);
  return buildAllocation({ allocationId: 'alc_test', createdAt: '2026-11-20T00:00:00Z', request, budget: request.budget!, batch, info, scores });
}

const expectHttpError = (fn: () => unknown, status: number, code: string) => {
  try {
    fn();
  } catch (e) {
    expect(e).toBeInstanceOf(MockHttpError);
    expect((e as MockHttpError).status).toBe(status);
    expect((e as MockHttpError).code).toBe(code);
    return;
  }
  throw new Error(`Không ném lỗi ${code}`);
};

describe('Backend giả: các mục tự kiểm tra C3', () => {
  it('4 khách cùng điểm C2, C10, c1, C1 với k=2 -> chọn C1, C10', () => {
    const ids = ['C2', 'C10', 'c1', 'C1'];
    const batch = batchOf(ids);
    const scores = ids.map((id) => ({ customer_id: id, score: 0.355, p_treated: null, p_control: null }));
    const a = allocate('response', batch, scores);
    expect(a.selected_customers.map((s) => s.customer_id)).toEqual(['C1', 'C10']);
    expect(a.all_customers.map((c) => c.customer_id)).toEqual(ids); // giữ thứ tự nhập
    expect(a.all_customers.map((c) => c.reason)).toEqual(['below_top_k', 'selected', 'below_top_k', 'selected']);
    expect(compareCodePoint('C10', 'C2')).toBeLessThan(0);
    expect(compareCodePoint('C2', 'c1')).toBeLessThan(0);
  });

  it('uplift: điểm âm nhận score_not_positive, không được chọn, có thể chọn ít hơn K', () => {
    const batch = batchOf(['A', 'B', 'C']);
    const scores = [
      { customer_id: 'A', score: 0.1, p_treated: 0.3, p_control: 0.2 },
      { customer_id: 'B', score: -0.05, p_treated: 0.2, p_control: 0.25 },
      { customer_id: 'C', score: 0, p_treated: 0.2, p_control: 0.2 },
    ];
    const a = allocate('uplift', batch, scores, { k: 3, k_pct: null });
    expect(a.selected_count).toBe(1);
    expect(a.all_customers.map((c) => c.reason)).toEqual(['selected', 'score_not_positive', 'score_not_positive']);
    expect(a.stats.positive_score_count).toBe(1);
    expect(a.variant).toBe('t_learner');
  });

  it('khách eligible=false vẫn có trong all_customers, đúng vị trí, score null', () => {
    const batch = batchOf(['A', 'B', 'C'], [true, false, true]);
    const scores = [
      { customer_id: 'A', score: 0.4, p_treated: null, p_control: null },
      { customer_id: 'C', score: 0.6, p_treated: null, p_control: null },
    ];
    const a = allocate('response', batch, scores);
    expect(a.all_customers[1]).toEqual({
      customer_id: 'B',
      eligible: false,
      score: null,
      p_treated: null,
      p_control: null,
      rank: null,
      selected: false,
      reason: 'not_eligible',
    });
    expect(a.selected_customers.map((s) => s.customer_id)).toEqual(['C', 'A']);
    expect(a.stats.positive_score_count).toBeNull();
  });

  it('k_pct=20 với 53 khách eligible -> k_effective = 11; tối thiểu là 1', () => {
    expect(computeKEffective({ k: null, k_pct: 20 }, 53)).toBe(11);
    expect(computeKEffective({ k: null, k_pct: 1 }, 10)).toBe(1);
    expect(computeKEffective({ k: 50, k_pct: null }, 7)).toBe(50);
  });

  it('budget sai quy tắc -> 400 INVALID_BUDGET', () => {
    expectHttpError(() => validateBudget({ k: 5, k_pct: 20 }), 400, 'INVALID_BUDGET');
    expectHttpError(() => validateBudget({ k: null, k_pct: null }), 400, 'INVALID_BUDGET');
    expectHttpError(() => validateBudget({ k: 0, k_pct: null }), 400, 'INVALID_BUDGET');
    expectHttpError(() => validateBudget({ k: 1.5, k_pct: null }), 400, 'INVALID_BUDGET');
    expectHttpError(() => validateBudget({ k: null, k_pct: 0 }), 400, 'INVALID_BUDGET');
    expectHttpError(() => validateBudget({ k: null, k_pct: 120 }), 400, 'INVALID_BUDGET');
    expect(validateBudget({ k: null, k_pct: 100 })).toEqual({ k: null, k_pct: 100 });
  });

  it('random/response có variant -> 400 INVALID_VARIANT; seed không nguyên -> 422', () => {
    expectHttpError(() => parseAllocationRequest({ campaign_id: 'c', batch_id: 'b', method: 'random', variant: 's_learner' }, info), 400, 'INVALID_VARIANT');
    expectHttpError(() => parseAllocationRequest({ campaign_id: 'c', batch_id: 'b', method: 'magic' }, info), 400, 'INVALID_METHOD');
    expectHttpError(() => parseAllocationRequest({ campaign_id: 'c', batch_id: 'b', method: 'random', seed: 1.5 }, info), 422, 'INVALID_REQUEST_BODY');
    expect(parseAllocationRequest({ campaign_id: 'c', batch_id: 'b', method: 'random' }, info).seed).toBe(42);
  });

  it('nhập tập khách: thiếu feature, trùng ID, rỗng, quá 5.000 khách', () => {
    expectHttpError(() => validateBatchRequest({ name: 'x', customers: [{ customer_id: 'A', features: { f0: 1 } }] }, info), 422, 'INVALID_FEATURE_SCHEMA');
    const full = Object.fromEntries(info.features.map((f) => [f.name, 0]));
    expectHttpError(
      () => validateBatchRequest({ name: 'x', customers: [{ customer_id: 'A', features: full }, { customer_id: 'A', features: full }] }, info),
      422,
      'DUPLICATE_CUSTOMER_ID',
    );
    expectHttpError(() => validateBatchRequest({ name: 'x', customers: [] }, info), 422, 'EMPTY_CUSTOMERS');
    const many = Array.from({ length: 5001 }, (_, i) => ({ customer_id: `C${i}`, features: full }));
    expectHttpError(() => validateBatchRequest({ name: 'x', customers: many }, info), 413, 'BATCH_TOO_LARGE');
    expectHttpError(() => validateBatchRequest({ name: 'x', customers: [{ customer_id: 'A', features: { ...full, f1: '1.5' } }] }, info), 422, 'INVALID_FEATURE_SCHEMA');
    const ok = validateBatchRequest(batchRequest, info);
    expect(ok.customers).toHaveLength(8);
    expect(ok.customers[2].eligible).toBe(false);
  });

  it('tái tạo đúng examples/allocation_response.json từ examples/predict_response.json', () => {
    const parsed = validateBatchRequest(batchRequest, info);
    const batch: StoredBatch = { ...batchOf([]), customers: parsed.customers, total_customers: 8, eligible_customers: 7 };
    const request = parseAllocationRequest({ campaign_id: 'cmp_90449357c1b7', batch_id: 'bat_03cf6fa9bf65', method: 'uplift', variant: 'default', seed: 42, budget: { k: 3, k_pct: null } }, info);
    const a = buildAllocation({
      allocationId: 'alc_727afd48420c',
      createdAt: '2026-11-20T14:05:42.017Z',
      request,
      budget: request.budget!,
      batch: { ...batch, batch_id: 'bat_03cf6fa9bf65' },
      info,
      scores: predictResponse.scores,
    });
    const expected = allocationExample as unknown as Allocation;
    expect(a.selected_customers).toEqual(expected.selected_customers);
    expect(a.all_customers).toEqual(expected.all_customers);
    expect(a.k_effective).toBe(expected.k_effective);
    expect(a.stats.positive_score_count).toBe(expected.stats.positive_score_count);
    expect(a.stats.min_selected_score).toBe(expected.stats.min_selected_score);
    expect(a.stats.max_selected_score).toBe(expected.stats.max_selected_score);
    expect(a.stats.average_selected_score).toBeCloseTo(expected.stats.average_selected_score as number, 15);
  });

  it('xuất CSV đúng cột, boolean true/false, null là ô trống, không làm tròn điểm', () => {
    const batch = batchOf(['A,1', 'B'], [true, false]);
    const a = allocate('response', batch, [{ customer_id: 'A,1', score: 0.123456789012345, p_treated: null, p_control: null }]);
    expect(exportCsv(a, 'all')).toBe(
      'customer_id,eligible,score,p_treated,p_control,rank,selected,reason\n"A,1",true,0.123456789012345,,,1,true,selected\nB,false,,,,,false,not_eligible\n',
    );
    expect(exportCsv(a, 'selected')).toBe('rank,customer_id,score\n1,"A,1",0.123456789012345\n');
    expectHttpError(() => exportCsv(a, 'oops'), 400, 'INVALID_REQUEST_PARAM');
  });

  it('/config = /v1/info + limits + defaults, khớp examples/config.json', () => {
    expect(buildConfig(info, true)).toEqual(configExample as unknown as AppConfig);
  });
});

describe('Model giả: công thức random ở mục B2', () => {
  it('seed 42 + C001 trùng giá trị tính bằng Python', async () => {
    // python: int(hashlib.sha256(b"42:C001").hexdigest()[:13], 16) / 16**13
    expect(await randomScore(42, 'C001')).toBe(0.19734948280311948);
    expect(await randomScore(7, 'C001')).toBe(0.3802323591238592);
    expect(await randomScore(42, '0123')).toBe(0.5770664520240576);
  });
});
