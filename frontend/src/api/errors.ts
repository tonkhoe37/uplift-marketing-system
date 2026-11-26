import { ApiError } from './client';

export type ErrorContext = 'allocation' | 'general';

/** Thông báo cố định theo mục D2 - Xử lý lỗi. */
export const MSG_MODEL_NOT_READY = 'Mô hình chưa sẵn sàng, vui lòng thử lại sau.';
export const MSG_SCHEMA_MISMATCH = 'Tập khách hàng không khớp phiên bản mô hình, vui lòng nhập lại.';

/**
 * Chuyển lỗi thành câu hiển thị cho người dùng.
 * Chỉ rẽ nhánh theo `error.code` (và HTTP status), không phân tích `message`.
 */
export function userMessage(err: unknown, context: ErrorContext = 'general'): string {
  if (err instanceof ApiError) {
    if (err.code === 'MODEL_NOT_READY' || err.code === 'MODEL_TIMEOUT') return MSG_MODEL_NOT_READY;
    if (err.code === 'INVALID_FEATURE_SCHEMA' && context === 'allocation') return MSG_SCHEMA_MISMATCH;
    if (err.message) return err.message;
    return `Lỗi ${err.status} (${err.code}).`;
  }
  if (err instanceof Error && err.message) return err.message;
  return 'Đã xảy ra lỗi không xác định.';
}

/** Mã lỗi để hiển thị nhỏ bên cạnh thông báo (giúp báo lỗi cho Backend dễ hơn). */
export function errorCode(err: unknown): string | null {
  if (err instanceof ApiError) return err.status ? `${err.status} ${err.code}` : err.code;
  return null;
}
