import { describe, expect, it } from 'vitest';
import { deltaEvidence, qualityStatus } from './evaluationDisplay';
import type { QualityCheck } from '../api/types';

const delta = (lower: number, upper: number) => ({ value: (lower + upper) / 2, ci95_lower: lower, ci95_upper: upper });
const check = (id: string, passed: boolean | null): QualityCheck => ({ id, passed, label: id, value: null, threshold: null, notes: null });

describe('evaluation display', () => {
  it('distinguishes positive, negative and inconclusive intervals, including zero boundaries', () => {
    expect(deltaEvidence(delta(131.17, 582.91))).toBe('Chênh lệch dương, CI 95% không chứa 0');
    expect(deltaEvidence(delta(-50.58, 771.64))).toBe('CI 95% chứa 0; chưa xác lập khác biệt thống kê');
    expect(deltaEvidence(delta(-20, -1))).toBe('Chênh lệch âm, CI 95% không chứa 0');
    expect(deltaEvidence(delta(0, 10))).toBe('CI 95% chứa 0; chưa xác lập khác biệt thống kê');
    expect(deltaEvidence(delta(-10, 0))).toBe('CI 95% chứa 0; chưa xác lập khác biệt thống kê');
  });
  it('does not interpret missing or invalid intervals', () => {
    for (const d of [null, undefined, delta(10, -10), delta(NaN, 2), delta(-1, Infinity)]) {
      expect(deltaEvidence(d)).toBe('Chưa có khoảng tin cậy hợp lệ');
    }
  });
  it('shows actual independent quality check states', () => {
    const checks = [check('Q6', false), check('Q7', true), check('Q5', null)];
    expect(qualityStatus(checks, 'Q6')).toBe('Không đạt');
    expect(qualityStatus(checks, 'Q7')).toBe('Đạt');
    expect(qualityStatus(checks, 'Q5')).toBe('Chưa đánh giá');
    expect(qualityStatus(checks, 'Q1')).toBe('Chưa đánh giá');
    expect(qualityStatus(undefined, 'Q7')).toBe('Chưa đánh giá');
  });
});
