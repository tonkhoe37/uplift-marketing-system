import type { DeltaWithCI, QualityCheck } from '../api/types';

/** Diễn giải CI để hiển thị; không thay đổi kết quả hoặc tiêu chí nghiên cứu. */
export function deltaEvidence(d: DeltaWithCI | null | undefined): string {
  if (!d || !Number.isFinite(d.ci95_lower) || !Number.isFinite(d.ci95_upper) || d.ci95_lower > d.ci95_upper) {
    return 'Chưa có khoảng tin cậy hợp lệ';
  }
  if (d.ci95_lower > 0) return 'Chênh lệch dương, CI 95% không chứa 0';
  if (d.ci95_upper < 0) return 'Chênh lệch âm, CI 95% không chứa 0';
  return 'CI 95% chứa 0; chưa xác lập khác biệt thống kê';
}

/** Lấy trạng thái thực tế, tránh suy diễn nguyên nhân từ chuỗi kết luận tổng quát. */
export function qualityStatus(checks: QualityCheck[] | undefined, id: string): string {
  const passed = checks?.find((q) => q.id === id)?.passed;
  return passed === true ? 'Đạt' : passed === false ? 'Không đạt' : 'Chưa đánh giá';
}
