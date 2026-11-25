import type {
  AllocationStatus,
  ConclusionLevel,
  Method,
  Reason,
  ResolvedVariant,
  ScoreType,
  UpliftVariant,
} from '../api/types';

/** Lý do hiển thị bằng tiếng Việt (mục D1.4). */
export const REASON_LABEL: Record<Reason, string> = {
  selected: 'Được chọn',
  below_top_k: 'Ngoài K',
  score_not_positive: 'Ưu đãi không giúp tăng',
  not_eligible: 'Không đủ điều kiện',
};

export const REASON_COLOR: Record<Reason, string> = {
  selected: 'green',
  below_top_k: 'default',
  score_not_positive: 'orange',
  not_eligible: 'red',
};

export const METHOD_LABEL: Record<Method, string> = {
  random: 'Random',
  response: 'Response',
  uplift: 'Uplift',
};

export const METHOD_HINT: Record<Method, string> = {
  random: 'Chọn ngẫu nhiên, dùng làm mốc so sánh.',
  response: 'Chọn khách có xác suất mua dự đoán cao nhất.',
  uplift: 'Chọn khách có mức tăng khả năng mua nhờ ưu đãi cao nhất (chỉ lấy uplift > 0).',
};

export const VARIANT_LABEL: Record<UpliftVariant, string> = {
  default: 'Mặc định',
  s_learner: 'S-Learner',
  t_learner: 'T-Learner',
};

export function methodLabel(method: Method, variant?: ResolvedVariant | null): string {
  if (method === 'uplift' && variant) return `Uplift (${VARIANT_LABEL[variant]})`;
  return METHOD_LABEL[method];
}

export const SCORE_TYPE_LABEL: Record<ScoreType, string> = {
  random_priority: 'Điểm ưu tiên ngẫu nhiên',
  conversion_probability: 'Xác suất mua dự đoán',
  uplift_probability_delta: 'Uplift dự đoán (p_treated − p_control)',
};

export const STATUS_LABEL: Record<AllocationStatus, string> = {
  draft: 'Bản nháp',
  approved: 'Đã phê duyệt',
};

/** Mức kết luận (mục D1.6). */
export const CONCLUSION_LABEL: Record<ConclusionLevel, string> = {
  evidence: 'Có bằng chứng Uplift tốt hơn',
  insufficient: 'Chưa đủ bằng chứng',
  no_improvement: 'Không cải thiện',
  none: 'Chưa có kết luận',
};

export const PROPENSITY_TYPE_LABEL: Record<'unknown' | 'constant' | 'per_customer', string> = {
  unknown: 'Chưa xác định',
  constant: 'Hằng số',
  per_customer: 'Theo từng khách',
};

export const DATABASE_LABEL: Record<'ok' | 'error' | 'not_configured', string> = {
  ok: 'Hoạt động',
  error: 'Lỗi',
  not_configured: 'Chưa cấu hình (chạy trong bộ nhớ)',
};
