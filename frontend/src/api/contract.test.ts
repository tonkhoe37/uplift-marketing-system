import { describe, expect, it } from 'vitest';
import allocation from '../mocks/fixtures/allocation_response.json';
import batch from '../mocks/fixtures/candidate_batch_response.json';
import campaign from '../mocks/fixtures/campaign_response.json';
import config from '../mocks/fixtures/config.json';
import evalCompleted from '../mocks/fixtures/evaluation_completed_MOCK_ONLY.json';
import evalFailed from '../mocks/fixtures/evaluation_failed_MOCK_ONLY.json';
import evalPending from '../mocks/fixtures/evaluation_pending.json';
import type { Allocation, AppConfig, Campaign, CandidateBatch, EvaluationReport } from './types';

/**
 * Kiểm tra kiểu dữ liệu của Frontend khớp JSON mẫu trong examples/ (lúc biên dịch, nhờ `satisfies`).
 * Nếu đổi tên trường trong types.ts mà lệch hợp đồng, `npm run typecheck` sẽ báo lỗi ngay.
 */
const typed = {
  config: config as AppConfig,
  batch: batch satisfies CandidateBatch,
  campaign: campaign as Campaign,
  allocation: allocation as Allocation,
  evaluations: [evalCompleted, evalPending, evalFailed] as EvaluationReport[],
};

describe('JSON mẫu khớp kiểu dữ liệu', () => {
  it('đủ các trường bắt buộc', () => {
    expect(typed.config.features.length).toBeGreaterThan(0);
    expect(typed.allocation.all_customers).toHaveLength(typed.allocation.total_customers);
    expect(typed.evaluations.map((e) => e.evaluation_status)).toEqual(['completed', 'pending', 'failed']);
    const completed = typed.evaluations[0];
    expect(completed.results).toHaveLength(16);
    expect(completed.diagnostics?.quality_checks.map((q) => q.id)).toEqual(['Q1', 'Q2', 'Q3', 'Q4', 'Q5', 'Q6', 'Q7']);
  });
});
