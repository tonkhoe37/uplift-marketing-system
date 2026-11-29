import type { Method, ResolvedVariant } from '../api/types';

/**
 * Bảng màu biểu đồ. Ba màu phân loại (blue, aqua, orange) đã chạy qua bộ kiểm tra
 * mù màu (CVD ΔE ≥ 9 cho mọi cặp). Random dùng xám vì là đường mốc.
 * Màu đi theo PHƯƠNG PHÁP, không đi theo thứ hạng: Response luôn xanh dương, T-Learner luôn cam...
 */
export const INK = {
  primary: '#1d2433',
  secondary: '#52514e',
  muted: '#898781',
  grid: '#e6e9ef',
  axis: '#c3c2b7',
  surface: '#ffffff',
};

export const SERIES = {
  blue: '#2a78d6',
  orange: '#eb6834',
  aqua: '#1baf7a',
  gray: '#9a988f',
  lightGray: '#d4d2cb',
};

/** Màu trạng thái, luôn đi kèm icon + chữ, không dùng một mình. */
export const STATUS = {
  good: '#0ca30c',
  critical: '#d03b3b',
  warning: '#fab219',
  neutral: '#898781',
};

export function methodColor(method: Method, variant: ResolvedVariant | null | undefined): string {
  if (method === 'random') return SERIES.gray;
  if (method === 'response') return SERIES.blue;
  if (variant === 's_learner') return SERIES.aqua;
  return SERIES.orange;
}

/** Pha màu với trắng để làm cột "dự đoán" nhạt hơn cột "thực tế" cùng tông. */
export function tint(hex: string, amount: number): string {
  const n = parseInt(hex.slice(1), 16);
  const r = (n >> 16) & 255;
  const g = (n >> 8) & 255;
  const b = n & 255;
  const mix = (c: number) => Math.round(c + (255 - c) * amount);
  return `#${[mix(r), mix(g), mix(b)].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}
