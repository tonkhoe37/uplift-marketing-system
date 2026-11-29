import { requestBlob, requestJson } from './client';
import type {
  Allocation,
  AllocationSummary,
  AppConfig,
  BackendHealth,
  BatchStatistics,
  Campaign,
  CandidateBatch,
  CreateAllocationRequest,
  CreateCampaignRequest,
  CreateCandidateBatchRequest,
  EvaluationReport,
  ExportScope,
  ListResponse,
} from './types';

/** 14 API Frontend -> Backend theo openapi-backend.yaml (tiền tố /api/v1). */
const id = (value: string) => encodeURIComponent(value);

export const api = {
  /** B1 */
  health: () => requestJson<BackendHealth>('GET', '/health'),
  /** B2 */
  getConfig: () => requestJson<AppConfig>('GET', '/config'),

  /** B3 */
  createBatch: (body: CreateCandidateBatchRequest) =>
    requestJson<CandidateBatch>('POST', '/candidate-batches', { body }),
  /** B4 */
  listBatches: () => requestJson<ListResponse<CandidateBatch>>('GET', '/candidate-batches'),
  /** B5 */
  getBatch: (batchId: string) => requestJson<CandidateBatch>('GET', `/candidate-batches/${id(batchId)}`),

  getBatchStatistics: (batchId: string) => requestJson<BatchStatistics>('GET', `/candidate-batches/${id(batchId)}/statistics`),

  /** B6 */
  createCampaign: (body: CreateCampaignRequest) => requestJson<Campaign>('POST', '/campaigns', { body }),
  /** B7 */
  listCampaigns: () => requestJson<ListResponse<Campaign>>('GET', '/campaigns'),
  /** B8 */
  getCampaign: (campaignId: string) => requestJson<Campaign>('GET', `/campaigns/${id(campaignId)}`),

  /** B9 */
  createAllocation: (body: CreateAllocationRequest) => requestJson<Allocation>('POST', '/allocations', { body }),
  /** B10 */
  listAllocations: (filters: { campaign_id?: string; batch_id?: string } = {}) =>
    requestJson<ListResponse<AllocationSummary>>('GET', '/allocations', { query: filters }),
  /** B11 */
  getAllocation: (allocationId: string) => requestJson<Allocation>('GET', `/allocations/${id(allocationId)}`),
  /** B12 */
  approveAllocation: (allocationId: string) =>
    requestJson<AllocationSummary>('POST', `/allocations/${id(allocationId)}/approve`),
  /** B13 */
  exportAllocation: (allocationId: string, scope: ExportScope) =>
    requestBlob(`/allocations/${id(allocationId)}/export`, { scope }),

  /** B14 */
  getEvaluation: () => requestJson<EvaluationReport>('GET', '/evaluation'),
};
