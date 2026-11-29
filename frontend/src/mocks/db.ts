import type { Allocation, AllocationSummary, Campaign } from '../api/types';
import { parseCandidatesCsv } from '../lib/csv';
import type { ModelInfoLike, StoredBatch } from './backend';
import { LIMITS } from './backend';
import modelInfoJson from './fixtures/model_info.json';
import sampleCsv from './fixtures/sample_candidates_MOCK.csv?raw';
import campaignRequest from './fixtures/campaign_request.json';

/** Thông tin Model giả, lấy nguyên từ examples/model_info.json (mock: true). */
export const MODEL_INFO = modelInfoJson as unknown as ModelInfoLike;

/** "Cơ sở dữ liệu" trong bộ nhớ của Backend giả. Mất khi tải lại trang. */
export const db = {
  batches: [] as StoredBatch[],
  campaigns: [] as Campaign[],
  allocations: [] as Allocation[],
};

export function newId(prefix: string): string {
  const bytes = new Uint8Array(6);
  globalThis.crypto.getRandomValues(bytes);
  return `${prefix}_${Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('')}`;
}

export const nowIso = () => new Date().toISOString();

export function toSummary(a: Allocation): AllocationSummary {
  const { stats: _stats, selected_customers: _sel, all_customers: _all, ...summary } = a;
  return summary;
}

export function toBatchResponse(b: StoredBatch) {
  const { customers: _customers, ...rest } = b;
  return rest;
}

/** Nạp sẵn 1 tập khách mẫu (200 khách) và 1 kịch bản để thử nhanh. */
export function seedDb(): void {
  db.batches = [];
  db.campaigns = [];
  db.allocations = [];
  const parsed = parseCandidatesCsv(sampleCsv, MODEL_INFO.features, LIMITS.max_customers_per_batch);
  if (parsed.errors.length === 0) {
    db.batches.push({
      batch_id: newId('bat'),
      name: 'Tập mẫu 200 khách (MOCK)',
      feature_schema_version: MODEL_INFO.feature_schema_version,
      total_customers: parsed.customers.length,
      eligible_customers: parsed.customers.filter((c) => c.eligible !== false).length,
      created_at: nowIso(),
      customers: parsed.customers.map((c) => ({
        customer_id: c.customer_id,
        eligible: c.eligible !== false,
        features: c.features,
      })),
    });
  }
  db.campaigns.push({
    campaign_id: newId('cmp'),
    name: campaignRequest.name,
    description: campaignRequest.description,
    treatment_id: MODEL_INFO.treatment.treatment_id,
    budget: { k: null, k_pct: campaignRequest.budget.k_pct },
    created_at: nowIso(),
  });
}

seedDb();
