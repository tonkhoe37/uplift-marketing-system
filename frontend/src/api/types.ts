/**
 * Kiểu dữ liệu theo đúng 2 file hợp đồng:
 *  - openapi-backend.yaml (Frontend -> Backend)
 *  - openapi-model.yaml   (các schema dùng chung: lỗi, feature, evaluation)
 * Tên trường giữ nguyên snake_case như JSON. KHÔNG đổi tên ở đây, nếu không sẽ lệch khi ghép.
 */

// ------------------------------------------------------------------ chung
export type Method = 'random' | 'response' | 'uplift';
export type UpliftVariant = 'default' | 's_learner' | 't_learner';
export type ResolvedVariant = 's_learner' | 't_learner';
export type ScoreType = 'random_priority' | 'conversion_probability' | 'uplift_probability_delta';

/** ApiError envelope (mục A4). */
export interface ApiErrorBody {
  error: {
    code: string;
    message: string;
    details: Record<string, unknown>;
  };
}

/** {tên_feature: số hữu hạn | null}. null = thiếu dữ liệu, Model tự impute. */
export type FeatureMap = Record<string, number | null>;

export interface DatasetInfo {
  name: string;
  version: string | null;
  source_url?: string | null;
}

export interface TreatmentInfo {
  treatment_id: string;
  treatment_code: string;
  control_code: string;
  label: string;
  verified: boolean;
}

export interface FeatureSpec {
  name: string;
  type: 'number';
  /** Key bắt buộc phải CÓ MẶT (giá trị vẫn được phép null). */
  required: boolean;
  description?: string | null;
}

export interface MethodSpec {
  method: Method;
  variants: ResolvedVariant[];
  default_variant: ResolvedVariant | null;
  score_type: ScoreType;
  score_range: number[];
}

/** Đúng MỘT trong hai trường khác null. */
export interface Budget {
  k: number | null;
  k_pct: number | null;
}

// ------------------------------------------------------------------ B1, B2
export interface BackendHealth {
  status: 'ok';
  database: 'ok' | 'error' | 'not_configured';
  model_service: {
    reachable: boolean;
    ready: boolean;
  };
}

export interface AppConfig {
  model_ready: boolean;
  mock_model: boolean;
  model_version: string | null;
  feature_schema_version: string | null;
  dataset: DatasetInfo;
  treatment: TreatmentInfo;
  outcome: string;
  methods: MethodSpec[];
  features: FeatureSpec[];
  limits: {
    max_customers_per_batch: number;
    max_k: number;
  };
  defaults: {
    seed: number;
    budget: Budget;
    method: Method;
    variant: string | null;
  };
}

// ------------------------------------------------------------------ B3, B4, B5
export interface InputCustomer {
  customer_id: string;
  eligible?: boolean;
  features: FeatureMap;
}

export interface CreateCandidateBatchRequest {
  name: string;
  expected_feature_schema_version?: string;
  customers: InputCustomer[];
}

export interface CandidateBatch {
  batch_id: string;
  name: string;
  feature_schema_version: string;
  total_customers: number;
  eligible_customers: number;
  created_at: string;
}

export interface BatchStatistics {
  total_customers: number;
  features: { name: string; valid_count: number; missing_count: number; mean: number | null; min: number | null; max: number | null }[];
  age_distribution: { label: string; count: number }[];
}

// ------------------------------------------------------------------ B6, B7, B8
export interface CreateCampaignRequest {
  name: string;
  description?: string | null;
  treatment_id: string;
  budget: Budget;
}

export interface Campaign {
  campaign_id: string;
  name: string;
  description: string | null;
  treatment_id: string;
  budget: Budget;
  created_at: string;
}

// ------------------------------------------------------------------ B9 .. B13
export interface CreateAllocationRequest {
  campaign_id: string;
  batch_id: string;
  method: Method;
  variant?: UpliftVariant | null;
  seed?: number;
  budget?: Budget | null;
}

export type AllocationStatus = 'draft' | 'approved';
export type Reason = 'selected' | 'below_top_k' | 'score_not_positive' | 'not_eligible';

export interface SelectedCustomer {
  customer_id: string;
  rank: number;
  score: number;
}

export interface AllocatedCustomer {
  customer_id: string;
  eligible: boolean;
  score: number | null;
  p_treated: number | null;
  p_control: number | null;
  rank: number | null;
  selected: boolean;
  reason: Reason;
}

export interface AllocationStats {
  average_selected_score: number | null;
  min_selected_score: number | null;
  max_selected_score: number | null;
  positive_score_count: number | null;
}

export interface AllocationSummary {
  allocation_id: string;
  campaign_id: string;
  batch_id: string;
  status: AllocationStatus;
  created_at: string;
  approved_at: string | null;
  method: Method;
  /** Variant ĐÃ resolve (không bao giờ là "default"). */
  variant: ResolvedVariant | null;
  seed: number;
  model_version: string;
  feature_schema_version: string;
  score_type: ScoreType;
  mock_model: boolean;
  budget: Budget;
  k_effective: number;
  total_customers: number;
  eligible_customers: number;
  selected_count: number;
}

export interface Allocation extends AllocationSummary {
  stats: AllocationStats;
  /** Thứ tự rank tăng dần. */
  selected_customers: SelectedCustomer[];
  /** Đúng số dòng và GIỮ THỨ TỰ INPUT của batch. */
  all_customers: AllocatedCustomer[];
}

export interface ListResponse<T> {
  items: T[];
}

export type ExportScope = 'all' | 'selected';

// ------------------------------------------------------------------ B14 (EvaluationReport)
export interface DeltaWithCI {
  value: number;
  ci95_lower: number;
  ci95_upper: number;
}

export interface EvaluationRow {
  method: Method;
  variant: ResolvedVariant | null;
  target_k_pct: number;
  k: number;
  k_pct: number;
  selected_count: number;
  incremental_conversions_at_k: number;
  ci95_lower: number;
  ci95_upper: number;
  delta_vs_random: DeltaWithCI | null;
  delta_vs_response: DeltaWithCI | null;
}

export interface AuucEntry {
  method: Method;
  variant: ResolvedVariant | null;
  value: number;
  definition: string;
}

export interface QiniCurve {
  method: Method;
  variant: ResolvedVariant | null;
  x_pct: number[];
  y: number[];
  y_unit: string;
  definition: string;
}

export interface StabilityEntry {
  method: Method;
  variant: ResolvedVariant | null;
  k_pct: number;
  n_runs: number;
  positive_delta_vs_random_runs: number | null;
  positive_delta_vs_response_runs: number | null;
  notes?: string | null;
}

export interface RuntimeEntry {
  method: Method;
  variant: ResolvedVariant | null;
  train_seconds?: number | null;
  score_ms_per_1k_rows?: number | null;
  peak_ram_mb?: number | null;
  environment?: string | null;
  notes?: string | null;
}

export interface CalibrationBin {
  /** 1 = nhóm score dự đoán CAO nhất. */
  bin: number;
  n_treated: number;
  n_control: number;
  predicted_uplift_mean: number;
  observed_uplift: number;
  ci95_lower: number;
  ci95_upper: number;
}

export interface UpliftCalibration {
  method: 'uplift';
  variant: ResolvedVariant;
  n_bins: number;
  bins: CalibrationBin[];
}

export interface QualityCheck {
  id: string;
  label: string;
  passed: boolean | null;
  value: number | string | null;
  threshold: string | null;
  notes: string | null;
}

export interface Diagnostics {
  randomization_check: {
    n_treated: number;
    n_control: number;
    treatment_rate: number;
    max_abs_smd: number;
    n_features_smd_gt_0_1: number;
    passed: boolean;
  };
  ate: {
    value: number;
    ci95_lower: number;
    ci95_upper: number;
  };
  response_model_auc: number | null;
  uplift_calibration: UpliftCalibration[];
  quality_checks: QualityCheck[];
}

export type EvaluationStatus = 'pending' | 'completed' | 'failed';
export type ConclusionLevel = 'none' | 'insufficient' | 'no_improvement' | 'evidence';

export interface EvaluationReport {
  evaluation_status: EvaluationStatus;
  mock: boolean;
  generated_at: string | null;
  model_version: string | null;
  dataset: DatasetInfo;
  treatment: TreatmentInfo | null;
  outcome: string | null;
  evaluation_split: 'validation' | 'test' | null;
  model_frozen_before_test: boolean;
  test_evaluated: boolean;
  n_evaluated: number | null;
  n_test: number | null;
  k_grid_pct: number[];
  k_primary_pct: number | null;
  estimator: {
    name: string | null;
    description: string | null;
  };
  ci_method: {
    name: string | null;
    n_bootstrap: number | null;
    unit: string | null;
  };
  propensity: {
    type: 'unknown' | 'constant' | 'per_customer';
    value: number | null;
    verified: boolean;
    source: string | null;
    notes: string | null;
  };
  results: EvaluationRow[];
  auuc: AuucEntry[];
  qini_curves: QiniCurve[];
  stability?: StabilityEntry[];
  runtime?: RuntimeEntry[];
  diagnostics?: Diagnostics | null;
  /** (v1.2, tùy chọn) Chân dung khách mà Response / Uplift chọn tại K chính. */
  segment_profile?: SegmentProfile | null;
  /** (v1.3, tùy chọn — phần mở rộng) Đường ngân sách trên validation và test. */
  budget_curves?: BudgetCurves | null;
  /** (v1.3, tùy chọn) Phân tích bổ sung sau khi xem test; không đổi conclusion. */
  supplementary_analysis?: SupplementaryAnalysis | null;
  conclusion: {
    level: ConclusionLevel;
    supports_uplift_over_baselines: boolean | null;
    text: string;
    limitations: string[];
  };
  error_message: string | null;
}

export type SegmentKey = 'all' | 'response' | 'uplift';

export interface SegmentGroup {
  key: SegmentKey;
  label: string;
  n: number;
  control_purchase_rate: number | null;
  treated_purchase_rate: number | null;
  observed_uplift: number | null;
  ci95_lower: number | null;
  ci95_upper: number | null;
}

export interface SegmentFeature {
  name: string;
  description?: string | null;
  mean: Partial<Record<SegmentKey, number | null>>;
  std_diff_vs_all: Partial<Record<SegmentKey, number | null>>;
}

export interface SegmentProfile {
  k_pct: number;
  uplift_variant: ResolvedVariant;
  groups: SegmentGroup[];
  features: SegmentFeature[];
  definition?: string | null;
}

export interface BudgetPolicyCurve {
  method: Method;
  variant: ResolvedVariant | null;
  n_offers: number[];
  incremental: number[];
  treated_purchases: number[];
  var_incremental: number[];
  var_treated_purchases: number[];
  cov_incremental_purchases: number[];
  var_offers?: number[];
  cov_incremental_offers?: number[];
  cov_purchases_offers?: number[];
  d_var_offers?: number[];
  d_cov_incremental_offers?: number[];
  d_cov_purchases_offers?: number[];
  d_var_incremental?: number[];
  d_var_treated_purchases?: number[];
  d_cov?: number[];
}

export interface BudgetSplit {
  n: number;
  policies: BudgetPolicyCurve[];
}

export interface BudgetCurves {
  variance_version?: number;
  grid_pct: number[];
  uplift_default_variant: ResolvedVariant;
  n_bootstrap?: number;
  definition?: string | null;
  splits: { validation?: BudgetSplit; test?: BudgetSplit };
}

export interface SupplementaryRow {
  method: Method;
  variant: ResolvedVariant | null;
  target_k_pct: number;
  incremental: number | null;
  ci95_lower: number | null;
  ci95_upper: number | null;
  delta_vs_response?: DeltaWithCI | null;
}

export interface SupplementaryAnalysis {
  post_hoc: boolean;
  estimator: string;
  description: string;
  k_grid_pct: number[];
  rows: SupplementaryRow[];
}
