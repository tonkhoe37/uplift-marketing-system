import dayjs from 'dayjs';
import utc from 'dayjs/plugin/utc';
import 'dayjs/locale/vi';
import type { Budget } from '../api/types';

dayjs.extend(utc);
dayjs.locale('vi');

/**
 * Mọi hàm ở đây CHỈ dùng để hiển thị. Dữ liệu gốc từ Backend giữ nguyên, không làm tròn (mục D2).
 * Số hiển thị theo kiểu Việt Nam: 1.234,5678.
 */
const cache = new Map<string, Intl.NumberFormat>();
function nf(min: number, max: number): Intl.NumberFormat {
  const key = `${min}-${max}`;
  let f = cache.get(key);
  if (!f) {
    f = new Intl.NumberFormat('vi-VN', { minimumFractionDigits: min, maximumFractionDigits: max });
    cache.set(key, f);
  }
  return f;
}

export const DASH = '—';

/** Điểm số: làm tròn 4 chữ số khi hiển thị. */
export function fmtScore(value: number | null | undefined, digits = 4): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return DASH;
  return nf(digits, digits).format(value);
}

/** Số thực tổng quát (tối đa `max` chữ số thập phân). */
export function fmtNum(value: number | null | undefined, max = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return DASH;
  return nf(0, max).format(value);
}

export function fmtInt(value: number | null | undefined): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return DASH;
  return nf(0, 0).format(value);
}

export function fmtPct(value: number | null | undefined, max = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return DASH;
  return `${nf(0, max).format(value)}%`;
}

/** Tỷ lệ 0..1 -> phần trăm. */
export function fmtRatioPct(value: number | null | undefined, max = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return DASH;
  return fmtPct(value * 100, max);
}

/** Số có dấu (+/-), dùng cho Δ. */
export function fmtSigned(value: number | null | undefined, max = 2): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return DASH;
  const s = nf(0, max).format(value);
  return value > 0 ? `+${s}` : s;
}

/** Khoảng tin cậy: "143,8 – 280" */
export function fmtRange(lower: number | null | undefined, upper: number | null | undefined, max = 2): string {
  if (lower === null || lower === undefined || upper === null || upper === undefined) return DASH;
  return `${fmtNum(lower, max)} – ${fmtNum(upper, max)}`;
}

/** Thời gian Backend trả về ở UTC -> hiển thị giờ máy người dùng. */
export function fmtDateTime(iso: string | null | undefined): string {
  if (!iso) return DASH;
  const d = dayjs(iso);
  return d.isValid() ? d.format('HH:mm:ss DD/MM/YYYY') : iso;
}

export function fmtBudget(budget: Budget | null | undefined): string {
  if (!budget) return DASH;
  if (budget.k !== null && budget.k !== undefined) return `${fmtInt(budget.k)} suất`;
  if (budget.k_pct !== null && budget.k_pct !== undefined) return `${fmtPct(budget.k_pct)} khách đủ điều kiện`;
  return DASH;
}

/** Giá trị gốc dạng máy (dấu chấm), dùng cho tooltip "giá trị đầy đủ". */
export function rawNumber(value: number | null | undefined): string {
  if (value === null || value === undefined) return 'null';
  return String(value);
}

export function sameBudget(a: Budget | null | undefined, b: Budget | null | undefined): boolean {
  if (!a || !b) return false;
  return a.k === b.k && a.k_pct === b.k_pct;
}
