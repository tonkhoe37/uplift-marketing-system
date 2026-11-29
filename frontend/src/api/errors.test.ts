import { describe, expect, it } from 'vitest';
import { ApiError, filenameFromDisposition } from './client';
import { MSG_MODEL_NOT_READY, MSG_SCHEMA_MISMATCH, userMessage } from './errors';

describe('Thông báo lỗi theo error.code (mục D2)', () => {
  it('MODEL_NOT_READY và MODEL_TIMEOUT dùng chung một câu', () => {
    expect(userMessage(new ApiError(503, 'MODEL_NOT_READY', 'Model is not ready'))).toBe(MSG_MODEL_NOT_READY);
    expect(userMessage(new ApiError(503, 'MODEL_TIMEOUT', 'anything'))).toBe(MSG_MODEL_NOT_READY);
  });

  it('INVALID_FEATURE_SCHEMA khi phân bổ -> yêu cầu nhập lại tập khách', () => {
    const e = new ApiError(422, 'INVALID_FEATURE_SCHEMA', 'Missing required feature: f1');
    expect(userMessage(e, 'allocation')).toBe(MSG_SCHEMA_MISMATCH);
    expect(userMessage(e)).toBe('Missing required feature: f1');
  });

  it('các lỗi khác hiển thị message của Backend', () => {
    expect(userMessage(new ApiError(400, 'INVALID_BUDGET', 'budget.k must be an integer in [1, 5000]'))).toBe(
      'budget.k must be an integer in [1, 5000]',
    );
  });

  it('đọc tên file từ Content-Disposition', () => {
    expect(filenameFromDisposition('attachment; filename="alc_1_all.csv"')).toBe('alc_1_all.csv');
    expect(filenameFromDisposition("attachment; filename*=UTF-8''ph%C3%A2n_b%E1%BB%95.csv")).toBe('phân_bổ.csv');
    expect(filenameFromDisposition(null)).toBeNull();
  });
});
