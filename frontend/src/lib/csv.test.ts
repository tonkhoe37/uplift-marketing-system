import { describe, expect, it } from 'vitest';
import type { FeatureSpec } from '../api/types';
import { parseCandidatesCsv, parseEligible, parseFeatureValue, templateHeader } from './csv';

const features: FeatureSpec[] = [
  { name: 'f0', type: 'number', required: true },
  { name: 'f1', type: 'number', required: true },
  { name: 'f2', type: 'number', required: false },
];

describe('Đọc CSV theo mục D2 / D3', () => {
  it('giữ customer_id "0123" dạng chuỗi, ô trống thành null, báo lỗi dòng thiếu cột', () => {
    const csv = ['customer_id,eligible,f0,f1,f2', '0123,true,1.5,,2', 'C2,false,0.1,0.2', 'C3,1,-3,4e-2,'].join('\n');
    const r = parseCandidatesCsv(csv, features, 5000);
    expect(r.customers[0].customer_id).toBe('0123');
    expect(r.customers[0].features).toEqual({ f0: 1.5, f1: null, f2: 2 });
    expect(r.customers[1].features).toEqual({ f0: -3, f1: 0.04, f2: null });
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatchObject({ line: 3, column: null });
    expect(r.errors[0].message).toContain('thiếu cột');
  });

  it('không đổi null thành 0 và không cắt khoảng trắng của customer_id', () => {
    const r = parseCandidatesCsv('customer_id,f0,f1\n  A ,,0', features, 5000);
    expect(r.errors).toHaveLength(0);
    expect(r.customers[0].customer_id).toBe('  A ');
    expect(r.customers[0].features.f0).toBeNull();
    expect(r.customers[0].features.f1).toBe(0);
    expect(r.warnings.some((w) => w.includes('khoảng trắng'))).toBe(true);
  });

  it('thiếu cột eligible thì mọi khách đủ điều kiện', () => {
    const r = parseCandidatesCsv('customer_id,f0,f1\nA,1,2\nB,3,4\n', features, 5000);
    expect(r.hasEligibleColumn).toBe(false);
    expect(r.customers.every((c) => c.eligible === true)).toBe(true);
    expect(r.eligibleCount).toBe(2);
  });

  it('eligible nhận true/false/1/0 và báo lỗi giá trị khác', () => {
    expect(parseEligible('true')).toBe(true);
    expect(parseEligible('FALSE')).toBe(false);
    expect(parseEligible('1')).toBe(true);
    expect(parseEligible('0')).toBe(false);
    expect(parseEligible('yes')).toBeUndefined();
    const r = parseCandidatesCsv('customer_id,eligible,f0,f1\nA,maybe,1,2', features, 5000);
    expect(r.errors[0]).toMatchObject({ line: 2, column: 'eligible', value: 'maybe' });
  });

  it('báo lỗi giá trị không phải số kèm dòng và cột', () => {
    const r = parseCandidatesCsv('customer_id,f0,f1\nA,abc,1\nB,1,NaN\nC,0x10,1\nD,1.5.2,1', features, 5000);
    expect(r.errors.map((e) => [e.line, e.column])).toEqual([
      [2, 'f0'],
      [3, 'f1'],
      [4, 'f0'],
      [5, 'f0'],
    ]);
    expect(parseFeatureValue(' 2.5 ')).toEqual({ ok: true, value: 2.5 });
    expect(parseFeatureValue('Infinity')).toEqual({ ok: false });
  });

  it('báo lỗi trùng customer_id (phân biệt hoa thường)', () => {
    const r = parseCandidatesCsv('customer_id,f0,f1\nA,1,1\na,1,1\nA,2,2', features, 5000);
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]).toMatchObject({ line: 4, column: 'customer_id', value: 'A' });
    expect(r.errors[0].message).toContain('dòng 2');
  });

  it('báo lỗi thiếu cột feature bắt buộc, bỏ qua cột thừa, cột tùy chọn được phép thiếu', () => {
    const missing = parseCandidatesCsv('customer_id,f0\nA,1', features, 5000);
    expect(missing.errors[0]).toMatchObject({ line: 1, column: 'f1' });

    const extra = parseCandidatesCsv('customer_id,f0,f1,treatment,conversion\nA,1,2,1,0', features, 5000);
    expect(extra.errors).toHaveLength(0);
    expect(extra.ignoredColumns).toEqual(['treatment', 'conversion']);
    expect(extra.customers[0].features).toEqual({ f0: 1, f1: 2 });
    expect(extra.missingOptionalFeatures).toEqual(['f2']);
  });

  it('dựng header theo danh sách feature truyền vào (không viết cứng)', () => {
    const other: FeatureSpec[] = [{ name: 'age', type: 'number', required: true }];
    expect(templateHeader(other)).toBe('customer_id,eligible,age');
    const r = parseCandidatesCsv('customer_id,age\nX,30', other, 5000);
    expect(r.customers[0].features).toEqual({ age: 30 });
  });

  it('chặn file vượt giới hạn số dòng', () => {
    const rows = ['customer_id,f0,f1', ...Array.from({ length: 6 }, (_, i) => `C${i},1,1`)];
    const r = parseCandidatesCsv(rows.join('\n'), features, 5);
    expect(r.errors[0].line).toBeNull();
    expect(r.errors[0].message).toContain('vượt giới hạn 5');
  });

  it('xử lý BOM của Excel, dòng trống, file dùng dấu chấm phẩy', () => {
    const bom = parseCandidatesCsv('﻿customer_id,f0,f1\r\nA,1,2\r\n\r\nB,3,4\r\n', features, 5000);
    expect(bom.errors).toHaveLength(0);
    expect(bom.customers.map((c) => c.customer_id)).toEqual(['A', 'B']);
    expect(bom.warnings.some((w) => w.includes('1 dòng trống'))).toBe(true);

    const semi = parseCandidatesCsv('customer_id;f0;f1\nA;1;2', features, 5000);
    expect(semi.errors[0].message).toContain('chấm phẩy');
  });

  it('file chỉ có header thì báo không có dữ liệu', () => {
    const r = parseCandidatesCsv('customer_id,f0,f1\n', features, 5000);
    expect(r.errors[0].message).toContain('không có dòng dữ liệu');
  });
});
