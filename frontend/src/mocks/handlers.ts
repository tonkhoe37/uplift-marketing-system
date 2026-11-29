import { delay, http, HttpResponse } from 'msw';
import type { EvaluationReport, Method, ResolvedVariant } from '../api/types';
import {
  buildAllocation,
  buildConfig,
  campaignFromRequest,
  checkModelScores,
  exportCsv,
  MockHttpError,
  parseAllocationRequest,
  validateBatchRequest,
  validateBudget,
  validateCampaignRequest,
  type ModelScore,
  type StoredCustomer,
} from './backend';
import { db, MODEL_INFO, newId, nowIso, toBatchResponse, toSummary } from './db';
import evaluationCompleted from './fixtures/evaluation_completed_MOCK_ONLY.json';
import evaluationFailed from './fixtures/evaluation_failed_MOCK_ONLY.json';
import evaluationPending from './fixtures/evaluation_pending.json';
import { mockProbabilities, mockResponseScore, randomScore } from './model';
import { getMockSettings } from './state';

const BASE = '*/api/v1';

const errorResponse = (e: MockHttpError) => HttpResponse.json(e.toBody(), { status: e.status });

const wait = () => delay(getMockSettings().latencyMs);

/** Body phải là JSON (415 nếu không), parse lỗi -> 422 INVALID_REQUEST_BODY. */
async function readJson(request: Request): Promise<unknown> {
  const type = request.headers.get('content-type') ?? '';
  if (!type.toLowerCase().includes('application/json')) {
    throw new MockHttpError(415, 'UNSUPPORTED_MEDIA_TYPE', 'Content-Type must be application/json');
  }
  const text = await request.text();
  try {
    return JSON.parse(text);
  } catch {
    throw new MockHttpError(422, 'INVALID_REQUEST_BODY', 'Malformed JSON body');
  }
}

/** Bọc handler: chờ độ trễ giả lập, đổi MockHttpError thành response lỗi chuẩn. */
function handle<A>(fn: (args: A) => Promise<Response> | Response) {
  return async (args: A) => {
    await wait();
    try {
      return await fn(args);
    } catch (e) {
      if (e instanceof MockHttpError) return errorResponse(e);
      console.error('[mock] lỗi ngoài dự kiến', e);
      return errorResponse(new MockHttpError(500, 'INTERNAL_ERROR', 'Unexpected error in mock backend'));
    }
  };
}

const param = (value: string | readonly string[] | undefined) => (Array.isArray(value) ? value[0] : (value as string));

/** Giả lập Model /v1/predict (chấm theo từng lô <= max_batch_size). */
async function scoreWithMockModel(
  method: Method,
  variant: ResolvedVariant | null,
  seed: number,
  customers: StoredCustomer[],
): Promise<ModelScore[]> {
  const out: ModelScore[] = [];
  for (let start = 0; start < customers.length; start += MODEL_INFO.max_batch_size) {
    const chunk = customers.slice(start, start + MODEL_INFO.max_batch_size);
    for (const c of chunk) {
      if (method === 'random') {
        out.push({ customer_id: c.customer_id, score: await randomScore(seed, c.customer_id), p_treated: null, p_control: null });
      } else if (method === 'response') {
        out.push({ customer_id: c.customer_id, score: mockResponseScore(c.features, MODEL_INFO.features), p_treated: null, p_control: null });
      } else {
        const p = mockProbabilities(c.features, MODEL_INFO.features, variant ?? 't_learner');
        out.push({ customer_id: c.customer_id, score: p.pTreated - p.pControl, p_treated: p.pTreated, p_control: p.pControl });
      }
    }
  }
  return out;
}

/** Bảng route để phân biệt 404 (sai đường dẫn) và 405 (sai phương thức). */
const ROUTES: { pattern: RegExp; methods: string[] }[] = [
  { pattern: /^\/api\/v1\/health$/, methods: ['GET'] },
  { pattern: /^\/api\/v1\/config$/, methods: ['GET'] },
  { pattern: /^\/api\/v1\/candidate-batches$/, methods: ['GET', 'POST'] },
  { pattern: /^\/api\/v1\/candidate-batches\/[^/]+$/, methods: ['GET'] },
  { pattern: /^\/api\/v1\/candidate-batches\/[^/]+\/statistics$/, methods: ['GET'] },
  { pattern: /^\/api\/v1\/campaigns$/, methods: ['GET', 'POST'] },
  { pattern: /^\/api\/v1\/campaigns\/[^/]+$/, methods: ['GET'] },
  { pattern: /^\/api\/v1\/allocations$/, methods: ['GET', 'POST'] },
  { pattern: /^\/api\/v1\/allocations\/[^/]+$/, methods: ['GET'] },
  { pattern: /^\/api\/v1\/allocations\/[^/]+\/approve$/, methods: ['POST'] },
  { pattern: /^\/api\/v1\/allocations\/[^/]+\/export$/, methods: ['GET'] },
  { pattern: /^\/api\/v1\/evaluation$/, methods: ['GET'] },
];

export const handlers = [
  // B1
  http.get(`${BASE}/health`, handle(() =>
    HttpResponse.json({
      status: 'ok',
      database: 'not_configured',
      model_service: { reachable: true, ready: getMockSettings().modelReady },
    }),
  )),

  // B2
  http.get(`${BASE}/config`, handle(() => HttpResponse.json(buildConfig(MODEL_INFO, getMockSettings().modelReady)))),

  // B3
  http.post(`${BASE}/candidate-batches`, handle(async ({ request }: { request: Request }) => {
    const { name, customers } = validateBatchRequest(await readJson(request), MODEL_INFO);
    const batch = {
      batch_id: newId('bat'),
      name,
      feature_schema_version: MODEL_INFO.feature_schema_version,
      total_customers: customers.length,
      eligible_customers: customers.filter((c) => c.eligible).length,
      created_at: nowIso(),
      customers,
    };
    db.batches.unshift(batch);
    return HttpResponse.json(toBatchResponse(batch), { status: 201 });
  })),

  // B4
  http.get(`${BASE}/candidate-batches`, handle(() => HttpResponse.json({ items: db.batches.map(toBatchResponse) }))),

  // B5
  http.get(`${BASE}/candidate-batches/:batchId`, handle(({ params }: { params: Record<string, string | readonly string[] | undefined> }) => {
    const batch = db.batches.find((b) => b.batch_id === param(params.batchId));
    if (!batch) throw new MockHttpError(404, 'NOT_FOUND', 'Candidate batch not found', { batch_id: param(params.batchId) });
    return HttpResponse.json(toBatchResponse(batch));
  })),

  http.get(`${BASE}/candidate-batches/:batchId/statistics`, handle(({params}:{params:Record<string,string|readonly string[]|undefined>})=>{
    const batch=db.batches.find(b=>b.batch_id===param(params.batchId));
    if(!batch) throw new MockHttpError(404,'NOT_FOUND','Candidate batch not found');
    const rows=batch.customers.map(c=>c.features);
    const names=Array.from(new Set(rows.flatMap(r=>Object.keys(r)))).sort();
    const features=names.map(name=>{const vals=rows.map(r=>r[name]).filter((v):v is number=>typeof v==='number');return {name,valid_count:vals.length,missing_count:rows.length-vals.length,mean:vals.length?vals.reduce((a,b)=>a+b,0)/vals.length:null,min:vals.length?Math.min(...vals):null,max:vals.length?Math.max(...vals):null};});
    const age_distribution=names.includes('age')?['<25','25–34','35–44','45–54','55+','Thiếu'].map((label,i)=>({label,count:rows.filter(r=>{const age=r.age;return (age==null?5:age<25?0:age<35?1:age<45?2:age<55?3:4)===i;}).length})):[];
    return HttpResponse.json({total_customers:rows.length,features,age_distribution});
  })),

  // B6
  http.post(`${BASE}/campaigns`, handle(async ({ request }: { request: Request }) => {
    const req = validateCampaignRequest(await readJson(request), MODEL_INFO);
    const campaign = campaignFromRequest(newId('cmp'), nowIso(), req);
    db.campaigns.unshift(campaign);
    return HttpResponse.json(campaign, { status: 201 });
  })),

  // B7
  http.get(`${BASE}/campaigns`, handle(() => HttpResponse.json({ items: db.campaigns }))),

  // B8
  http.get(`${BASE}/campaigns/:campaignId`, handle(({ params }: { params: Record<string, string | readonly string[] | undefined> }) => {
    const campaign = db.campaigns.find((c) => c.campaign_id === param(params.campaignId));
    if (!campaign) throw new MockHttpError(404, 'NOT_FOUND', 'Campaign not found', { campaign_id: param(params.campaignId) });
    return HttpResponse.json(campaign);
  })),

  // B9
  http.post(`${BASE}/allocations`, handle(async ({ request }: { request: Request }) => {
    const settings = getMockSettings();
    const req = parseAllocationRequest(await readJson(request), MODEL_INFO);
    const campaign = db.campaigns.find((c) => c.campaign_id === req.campaign_id);
    if (!campaign) throw new MockHttpError(404, 'NOT_FOUND', 'Campaign not found', { campaign_id: req.campaign_id });
    const batch = db.batches.find((b) => b.batch_id === req.batch_id);
    if (!batch) throw new MockHttpError(404, 'NOT_FOUND', 'Candidate batch not found', { batch_id: req.batch_id });
    const budget = req.budget ?? validateBudget(campaign.budget, 'campaign.budget');
    if (batch.feature_schema_version !== MODEL_INFO.feature_schema_version) {
      throw new MockHttpError(422, 'INVALID_FEATURE_SCHEMA', 'Batch feature_schema_version does not match the model', {
        batch_id: batch.batch_id,
      });
    }
    if (!settings.modelReady || settings.failMode === 'MODEL_NOT_READY') {
      throw new MockHttpError(503, 'MODEL_NOT_READY', 'Model is not ready');
    }
    if (settings.failMode === 'MODEL_TIMEOUT') {
      await delay(1500);
      throw new MockHttpError(503, 'MODEL_TIMEOUT', 'Model did not respond within 30 seconds');
    }
    const eligible = batch.customers.filter((c) => c.eligible);
    let scores = await scoreWithMockModel(req.method, req.variant, req.seed, eligible);
    if (settings.failMode === 'MODEL_BAD_RESPONSE') scores = scores.slice(1);
    checkModelScores(eligible.map((c) => c.customer_id), scores);
    const allocation = buildAllocation({
      allocationId: newId('alc'),
      createdAt: nowIso(),
      request: req,
      budget,
      batch,
      info: MODEL_INFO,
      scores,
    });
    db.allocations.unshift(allocation);
    return HttpResponse.json(allocation, { status: 201 });
  })),

  // B10
  http.get(`${BASE}/allocations`, handle(({ request }: { request: Request }) => {
    const url = new URL(request.url);
    const campaignId = url.searchParams.get('campaign_id');
    const batchId = url.searchParams.get('batch_id');
    const items = db.allocations
      .filter((a) => (!campaignId || a.campaign_id === campaignId) && (!batchId || a.batch_id === batchId))
      .map(toSummary);
    return HttpResponse.json({ items });
  })),

  // B11
  http.get(`${BASE}/allocations/:allocationId`, handle(({ params }: { params: Record<string, string | readonly string[] | undefined> }) => {
    const allocation = db.allocations.find((a) => a.allocation_id === param(params.allocationId));
    if (!allocation) throw new MockHttpError(404, 'NOT_FOUND', 'Allocation not found', { allocation_id: param(params.allocationId) });
    return HttpResponse.json(allocation);
  })),

  // B12 (idempotent: gọi lại không đổi approved_at)
  http.post(`${BASE}/allocations/:allocationId/approve`, handle(({ params }: { params: Record<string, string | readonly string[] | undefined> }) => {
    const allocation = db.allocations.find((a) => a.allocation_id === param(params.allocationId));
    if (!allocation) throw new MockHttpError(404, 'NOT_FOUND', 'Allocation not found', { allocation_id: param(params.allocationId) });
    if (allocation.status !== 'approved') {
      allocation.status = 'approved';
      allocation.approved_at = nowIso();
    }
    return HttpResponse.json(toSummary(allocation));
  })),

  // B13
  http.get(`${BASE}/allocations/:allocationId/export`, handle(({ params, request }: { params: Record<string, string | readonly string[] | undefined>; request: Request }) => {
    const allocation = db.allocations.find((a) => a.allocation_id === param(params.allocationId));
    if (!allocation) throw new MockHttpError(404, 'NOT_FOUND', 'Allocation not found', { allocation_id: param(params.allocationId) });
    const scope = new URL(request.url).searchParams.get('scope') ?? 'all';
    const csv = exportCsv(allocation, scope);
    return new HttpResponse(csv, {
      status: 200,
      headers: {
        'Content-Type': 'text/csv; charset=utf-8',
        'Content-Disposition': `attachment; filename="${allocation.allocation_id}_${scope}.csv"`,
      },
    });
  })),

  // B14 (chuyển nguyên văn báo cáo của Model; 3 trạng thái chọn trong bảng điều khiển mock)
  http.get(`${BASE}/evaluation`, handle(() => {
    const mode = getMockSettings().evalMode;
    const report = (mode === 'pending' ? evaluationPending : mode === 'failed' ? evaluationFailed : evaluationCompleted) as unknown as EvaluationReport;
    return HttpResponse.json(report);
  })),

  // Mọi đường dẫn khác dưới /api/v1: 404 ROUTE_NOT_FOUND hoặc 405 METHOD_NOT_ALLOWED
  http.all(`${BASE}/*`, handle(({ request }: { request: Request }) => {
    const path = new URL(request.url).pathname;
    const route = ROUTES.find((r) => r.pattern.test(path));
    if (route && !route.methods.includes(request.method)) {
      throw new MockHttpError(405, 'METHOD_NOT_ALLOWED', `Method ${request.method} not allowed for ${path}`);
    }
    throw new MockHttpError(404, 'ROUTE_NOT_FOUND', `No route for ${path}`);
  })),
];
