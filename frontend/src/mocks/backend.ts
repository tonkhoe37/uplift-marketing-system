import type {
  Allocation,
  AllocatedCustomer,
  ApiErrorBody,
  AppConfig,
  Budget,
  Campaign,
  CandidateBatch,
  DatasetInfo,
  FeatureMap,
  FeatureSpec,
  Method,
  MethodSpec,
  ResolvedVariant,
  SelectedCustomer,
  TreatmentInfo,
} from '../api/types';

/**
 * Logic của Backend GIẢ, viết theo đúng quy tắc mục C2 của tài liệu nhóm.
 * Chỉ để Frontend chạy độc lập khi chưa có Backend thật. Người 2 có thể dùng làm đối chiếu.
 * Các hàm ở đây là hàm thuần (không phụ thuộc MSW) để viết unit test được.
 */

export class MockHttpError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }

  toBody(): ApiErrorBody {
    return { error: { code: this.code, message: this.message, details: this.details } };
  }
}

/** Thông tin model mà Backend giả "nhận" từ Model /v1/info. */
export interface ModelInfoLike {
  mock: boolean;
  model_version: string;
  feature_schema_version: string;
  dataset: DatasetInfo;
  treatment: TreatmentInfo;
  outcome: string;
  methods: MethodSpec[];
  features: FeatureSpec[];
  max_batch_size: number;
}

export const LIMITS = { max_customers_per_batch: 5000, max_k: 5000 };
export const DEFAULTS: AppConfig['defaults'] = {
  seed: 42,
  budget: { k: null, k_pct: 20 },
  method: 'uplift',
  variant: 'default',
};

export interface StoredCustomer {
  customer_id: string;
  eligible: boolean;
  features: FeatureMap;
}

export interface StoredBatch extends CandidateBatch {
  customers: StoredCustomer[];
}

export interface ModelScore {
  customer_id: string;
  score: number;
  p_treated: number | null;
  p_control: number | null;
}

// ------------------------------------------------------------------ tiện ích
const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);
const isFiniteNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

/** So sánh chuỗi theo code point, giống sorted() mặc định của Python ("C10" < "C2"). */
export function compareCodePoint(a: string, b: string): number {
  const ia = a[Symbol.iterator]();
  const ib = b[Symbol.iterator]();
  for (;;) {
    const x = ia.next();
    const y = ib.next();
    if (x.done && y.done) return 0;
    if (x.done) return -1;
    if (y.done) return 1;
    const cx = x.value.codePointAt(0) ?? 0;
    const cy = y.value.codePointAt(0) ?? 0;
    if (cx !== cy) return cx < cy ? -1 : 1;
  }
}

/** /config = Model /v1/info (giữ nguyên các trường) + limits + defaults (mục C2). */
export function buildConfig(info: ModelInfoLike, modelReady: boolean): AppConfig {
  return {
    model_ready: modelReady,
    mock_model: info.mock,
    model_version: info.model_version,
    feature_schema_version: info.feature_schema_version,
    dataset: info.dataset,
    treatment: info.treatment,
    outcome: info.outcome,
    methods: info.methods,
    features: info.features,
    limits: { ...LIMITS },
    defaults: { ...DEFAULTS, budget: { ...DEFAULTS.budget } },
  };
}

// ------------------------------------------------------------------ B3: nhập tập khách
export function validateBatchRequest(
  body: unknown,
  info: ModelInfoLike,
): { name: string; customers: StoredCustomer[] } {
  if (!isObject(body)) throw new MockHttpError(422, 'INVALID_REQUEST_BODY', 'Body must be a JSON object');
  const { name, customers, expected_feature_schema_version: expected } = body;
  if (typeof name !== 'string' || name.length < 1 || name.length > 200) {
    throw new MockHttpError(422, 'INVALID_REQUEST_BODY', 'name must be a string of 1-200 characters', {
      field: 'name',
    });
  }
  if (!Array.isArray(customers)) {
    throw new MockHttpError(422, 'INVALID_REQUEST_BODY', 'customers must be an array', { field: 'customers' });
  }
  if (customers.length === 0) throw new MockHttpError(422, 'EMPTY_CUSTOMERS', 'customers must not be empty');
  if (customers.length > LIMITS.max_customers_per_batch) {
    throw new MockHttpError(
      413,
      'BATCH_TOO_LARGE',
      `Batch has ${customers.length} customers, max is ${LIMITS.max_customers_per_batch}`,
      { max_customers_per_batch: LIMITS.max_customers_per_batch },
    );
  }
  if (expected !== undefined && expected !== info.feature_schema_version) {
    throw new MockHttpError(
      422,
      'INVALID_FEATURE_SCHEMA',
      `expected_feature_schema_version ${String(expected)} != ${info.feature_schema_version}`,
      { field: 'expected_feature_schema_version' },
    );
  }

  const seen = new Set<string>();
  const result: StoredCustomer[] = [];
  for (const raw of customers) {
    if (!isObject(raw)) throw new MockHttpError(422, 'INVALID_REQUEST_BODY', 'Each customer must be an object');
    const id = raw.customer_id;
    if (typeof id !== 'string' || id.length < 1 || id.length > 128) {
      throw new MockHttpError(422, 'INVALID_REQUEST_BODY', 'customer_id must be a string of 1-128 characters', {
        field: 'customer_id',
      });
    }
    if (raw.eligible !== undefined && typeof raw.eligible !== 'boolean') {
      throw new MockHttpError(422, 'INVALID_REQUEST_BODY', 'eligible must be a boolean', {
        customer_id: id,
        field: 'eligible',
      });
    }
    if (!isObject(raw.features)) {
      throw new MockHttpError(422, 'INVALID_REQUEST_BODY', 'features must be an object', {
        customer_id: id,
        field: 'features',
      });
    }
    const features: FeatureMap = {};
    for (const spec of info.features) {
      const has = Object.prototype.hasOwnProperty.call(raw.features, spec.name);
      if (!has) {
        if (spec.required) {
          throw new MockHttpError(422, 'INVALID_FEATURE_SCHEMA', `Missing required feature: ${spec.name}`, {
            customer_id: id,
            field: spec.name,
          });
        }
        continue;
      }
      const value = raw.features[spec.name];
      if (value !== null && !isFiniteNumber(value)) {
        throw new MockHttpError(422, 'INVALID_FEATURE_SCHEMA', `Feature ${spec.name} must be a number or null`, {
          customer_id: id,
          field: spec.name,
        });
      }
      features[spec.name] = value as number | null;
    }
    if (seen.has(id)) {
      throw new MockHttpError(422, 'DUPLICATE_CUSTOMER_ID', `Duplicate customer_id: ${id}`, { customer_id: id });
    }
    seen.add(id);
    result.push({ customer_id: id, eligible: raw.eligible === undefined ? true : raw.eligible, features });
  }
  return { name, customers: result };
}

// ------------------------------------------------------------------ B6: kịch bản
export function validateBudget(budget: unknown, field = 'budget'): Budget {
  if (!isObject(budget)) {
    throw new MockHttpError(400, 'INVALID_BUDGET', `${field} must be an object`, { field });
  }
  const k = budget.k ?? null;
  const kPct = budget.k_pct ?? null;
  if ((k === null) === (kPct === null)) {
    throw new MockHttpError(400, 'INVALID_BUDGET', `${field} must set exactly one of k, k_pct`, { field });
  }
  if (k !== null) {
    if (typeof k !== 'number' || !Number.isInteger(k) || k < 1 || k > LIMITS.max_k) {
      throw new MockHttpError(400, 'INVALID_BUDGET', `${field}.k must be an integer in [1, ${LIMITS.max_k}]`, {
        field: `${field}.k`,
      });
    }
    return { k, k_pct: null };
  }
  if (!isFiniteNumber(kPct) || kPct <= 0 || kPct > 100) {
    throw new MockHttpError(400, 'INVALID_BUDGET', `${field}.k_pct must be a number in (0, 100]`, {
      field: `${field}.k_pct`,
    });
  }
  return { k: null, k_pct: kPct };
}

export function validateCampaignRequest(
  body: unknown,
  info: ModelInfoLike,
): { name: string; description: string | null; treatment_id: string; budget: Budget } {
  if (!isObject(body)) throw new MockHttpError(422, 'INVALID_REQUEST_BODY', 'Body must be a JSON object');
  const { name, description, treatment_id: treatmentId, budget } = body;
  if (typeof name !== 'string' || name.length < 1 || name.length > 200) {
    throw new MockHttpError(422, 'INVALID_REQUEST_BODY', 'name must be a string of 1-200 characters', {
      field: 'name',
    });
  }
  if (description !== undefined && description !== null && (typeof description !== 'string' || description.length > 2000)) {
    throw new MockHttpError(422, 'INVALID_REQUEST_BODY', 'description must be a string of at most 2000 characters', {
      field: 'description',
    });
  }
  if (typeof treatmentId !== 'string') {
    throw new MockHttpError(422, 'INVALID_REQUEST_BODY', 'treatment_id is required', { field: 'treatment_id' });
  }
  if (treatmentId !== info.treatment.treatment_id) {
    throw new MockHttpError(400, 'INVALID_TREATMENT', `Unsupported treatment_id: ${treatmentId}`, {
      field: 'treatment_id',
    });
  }
  return {
    name,
    description: typeof description === 'string' ? description : null,
    treatment_id: treatmentId,
    budget: validateBudget(budget),
  };
}

// ------------------------------------------------------------------ B9: phân bổ
export interface ParsedAllocationRequest {
  campaign_id: string;
  batch_id: string;
  method: Method;
  /** Variant đã resolve (null với random/response). */
  variant: ResolvedVariant | null;
  seed: number;
  budget: Budget | null;
}

export function parseAllocationRequest(body: unknown, info: ModelInfoLike): ParsedAllocationRequest {
  if (!isObject(body)) throw new MockHttpError(422, 'INVALID_REQUEST_BODY', 'Body must be a JSON object');
  const { campaign_id: campaignId, batch_id: batchId, method, variant, seed, budget } = body;
  if (method === undefined) {
    throw new MockHttpError(422, 'INVALID_REQUEST_BODY', 'method is required', { field: 'method' });
  }
  if (method !== 'random' && method !== 'response' && method !== 'uplift') {
    throw new MockHttpError(400, 'INVALID_METHOD', `Invalid method: ${String(method)}`, { field: 'method' });
  }
  let resolved: ResolvedVariant | null = null;
  if (method === 'uplift') {
    if (variant === undefined || variant === null || variant === 'default') {
      const spec = info.methods.find((m) => m.method === 'uplift');
      resolved = spec?.default_variant ?? 't_learner';
    } else if (variant === 's_learner' || variant === 't_learner') {
      resolved = variant;
    } else {
      throw new MockHttpError(400, 'INVALID_VARIANT', `Invalid variant: ${String(variant)}`, { field: 'variant' });
    }
  } else if (variant !== undefined && variant !== null) {
    throw new MockHttpError(400, 'INVALID_VARIANT', `variant must be null for method ${method}`, {
      field: 'variant',
    });
  }
  const seedValue = seed === undefined ? DEFAULTS.seed : seed;
  if (typeof seedValue !== 'number' || !Number.isInteger(seedValue)) {
    throw new MockHttpError(422, 'INVALID_REQUEST_BODY', 'seed must be an integer', { field: 'seed' });
  }
  if (typeof campaignId !== 'string' || typeof batchId !== 'string') {
    throw new MockHttpError(422, 'INVALID_REQUEST_BODY', 'campaign_id and batch_id are required');
  }
  return {
    campaign_id: campaignId,
    batch_id: batchId,
    method,
    variant: resolved,
    seed: seedValue,
    budget: budget === undefined || budget === null ? null : validateBudget(budget),
  };
}

/** k_effective = k nếu có; nếu dùng k_pct: max(1, ceil(eligible * k_pct / 100)). */
export function computeKEffective(budget: Budget, eligibleCount: number): number {
  if (budget.k !== null) return budget.k;
  return Math.max(1, Math.ceil((eligibleCount * (budget.k_pct as number)) / 100));
}

/** Kiểm tra dữ liệu Model trả về: đủ điểm, đúng thứ tự, không NaN (nếu sai -> 502). */
export function checkModelScores(expectedIds: string[], scores: ModelScore[]): void {
  const bad = () => new MockHttpError(502, 'MODEL_BAD_RESPONSE', 'Model returned an invalid response');
  if (scores.length !== expectedIds.length) throw bad();
  scores.forEach((s, i) => {
    if (s.customer_id !== expectedIds[i] || !isFiniteNumber(s.score)) throw bad();
  });
}

export function buildAllocation(args: {
  allocationId: string;
  createdAt: string;
  request: ParsedAllocationRequest;
  budget: Budget;
  batch: StoredBatch;
  info: ModelInfoLike;
  scores: ModelScore[];
}): Allocation {
  const { allocationId, createdAt, request, budget, batch, info, scores } = args;
  const eligible = batch.customers.filter((c) => c.eligible);
  const kEffective = computeKEffective(budget, eligible.length);
  const byId = new Map(scores.map((s) => [s.customer_id, s]));

  // Sắp xếp: điểm giảm dần; bằng điểm thì customer_id tăng dần theo code point.
  const order = [...scores].sort((a, b) => (b.score !== a.score ? b.score - a.score : compareCodePoint(a.customer_id, b.customer_id)));

  const rankOf = new Map<string, number>();
  const reasonOf = new Map<string, AllocatedCustomer['reason']>();
  const selected: SelectedCustomer[] = [];
  for (const s of order) {
    if (request.method === 'uplift' && s.score <= 0) {
      reasonOf.set(s.customer_id, 'score_not_positive');
    } else if (selected.length < kEffective) {
      const rank = selected.length + 1;
      selected.push({ customer_id: s.customer_id, rank, score: s.score });
      rankOf.set(s.customer_id, rank);
      reasonOf.set(s.customer_id, 'selected');
    } else {
      reasonOf.set(s.customer_id, 'below_top_k');
    }
  }

  const allCustomers: AllocatedCustomer[] = batch.customers.map((c) => {
    if (!c.eligible) {
      return {
        customer_id: c.customer_id,
        eligible: false,
        score: null,
        p_treated: null,
        p_control: null,
        rank: null,
        selected: false,
        reason: 'not_eligible',
      };
    }
    const s = byId.get(c.customer_id) as ModelScore;
    const rank = rankOf.get(c.customer_id) ?? null;
    return {
      customer_id: c.customer_id,
      eligible: true,
      score: s.score,
      p_treated: s.p_treated,
      p_control: s.p_control,
      rank,
      selected: rank !== null,
      reason: reasonOf.get(c.customer_id) as AllocatedCustomer['reason'],
    };
  });

  const selectedScores = selected.map((s) => s.score);
  const methodSpec = info.methods.find((m) => m.method === request.method) as MethodSpec;

  return {
    allocation_id: allocationId,
    campaign_id: request.campaign_id,
    batch_id: request.batch_id,
    status: 'draft',
    created_at: createdAt,
    approved_at: null,
    method: request.method,
    variant: request.variant,
    seed: request.seed,
    model_version: info.model_version,
    feature_schema_version: info.feature_schema_version,
    score_type: methodSpec.score_type,
    mock_model: info.mock,
    budget,
    k_effective: kEffective,
    total_customers: batch.customers.length,
    eligible_customers: eligible.length,
    selected_count: selected.length,
    stats: {
      average_selected_score: selectedScores.length
        ? selectedScores.reduce((sum, v) => sum + v, 0) / selectedScores.length
        : null,
      min_selected_score: selectedScores.length ? Math.min(...selectedScores) : null,
      max_selected_score: selectedScores.length ? Math.max(...selectedScores) : null,
      positive_score_count: request.method === 'uplift' ? scores.filter((s) => s.score > 0).length : null,
    },
    selected_customers: selected,
    all_customers: allCustomers,
  };
}

// ------------------------------------------------------------------ B13: xuất CSV
function csvCell(value: string | number | boolean | null): string {
  if (value === null) return '';
  const text = typeof value === 'boolean' ? (value ? 'true' : 'false') : String(value);
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

export function exportCsv(allocation: Allocation, scope: string): string {
  if (scope === 'selected') {
    const lines = ['rank,customer_id,score'];
    for (const s of allocation.selected_customers) lines.push([s.rank, s.customer_id, s.score].map(csvCell).join(','));
    return lines.join('\n') + '\n';
  }
  if (scope === 'all') {
    const lines = ['customer_id,eligible,score,p_treated,p_control,rank,selected,reason'];
    for (const c of allocation.all_customers) {
      lines.push(
        [c.customer_id, c.eligible, c.score, c.p_treated, c.p_control, c.rank, c.selected, c.reason].map(csvCell).join(','),
      );
    }
    return lines.join('\n') + '\n';
  }
  throw new MockHttpError(400, 'INVALID_REQUEST_PARAM', 'scope must be "all" or "selected"', { field: 'scope' });
}

export function campaignFromRequest(
  id: string,
  createdAt: string,
  req: { name: string; description: string | null; treatment_id: string; budget: Budget },
): Campaign {
  return { campaign_id: id, name: req.name, description: req.description, treatment_id: req.treatment_id, budget: req.budget, created_at: createdAt };
}
