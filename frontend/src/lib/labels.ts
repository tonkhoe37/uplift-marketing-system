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
  below_top_k: 'Ngoài hạn mức lựa chọn',
  score_not_positive: 'Uplift dự đoán không dương',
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
  response: 'Ưu tiên khách có xác suất mua dự đoán cao khi có ưu đãi.',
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
  uplift_probability_delta: 'Mức tăng xác suất mua dự đoán (Uplift)',
};

export const STATUS_LABEL: Record<AllocationStatus, string> = {
  draft: 'Chưa phê duyệt',
  approved: 'Đã phê duyệt',
};

/** Mức kết luận (mục D1.6). */
export const CONCLUSION_LABEL: Record<ConclusionLevel, string> = {
  evidence: 'Có bằng chứng Uplift vượt Response',
  insufficient: 'Chưa đủ bằng chứng Uplift vượt Response',
  no_improvement: 'Không ghi nhận cải thiện theo tiêu chí nghiên cứu',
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

/** Nhãn hiển thị cho schema X5; tên field API không đổi. */
export const FEATURE_LABEL: Record<string, string> = {
  "age": "Tuổi",
  "gender_f": "Khách nữ",
  "gender_m": "Khách nam",
  "days_since_issue": "Thời gian có thẻ (ngày)",
  "has_redeemed": "Đã từng đổi điểm",
  "days_issue_to_redeem": "Thời gian đến lần đổi điểm đầu (ngày)",
  "n_transactions": "Tổng số lần mua",
  "n_transactions_30d": "Số lần mua – 30 ngày",
  "total_spend": "Tổng chi tiêu (RUB)",
  "spend_30d": "Chi tiêu – 30 ngày (RUB)",
  "avg_check": "Chi tiêu mỗi lần mua (RUB)",
  "recency_days": "Ngày từ lần mua gần nhất",
  "tenure_days": "Ngày từ lần mua đầu tiên",
  "n_stores": "Số cửa hàng đã mua",
  "avg_items_per_txn": "Số dòng sản phẩm/lần mua",
  "regular_points_received": "Điểm thưởng thường đã nhận",
  "express_points_received": "Điểm khuyến mãi đã nhận",
  "regular_points_spent": "Điểm thưởng thường đã tiêu",
  "express_points_spent": "Điểm khuyến mãi đã tiêu"
};
