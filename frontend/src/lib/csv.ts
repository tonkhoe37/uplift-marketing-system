import Papa from 'papaparse';
import type { FeatureSpec, InputCustomer } from '../api/types';

/**
 * Đọc và kiểm tra file CSV khách hàng theo mục D2:
 *  - Header: customer_id,eligible,<feature>; tên feature lấy từ /config.features, không viết cứng.
 *  - customer_id đọc dạng chuỗi, giữ nguyên từng ký tự ("0123" vẫn là "0123", không cắt khoảng trắng).
 *  - Ô trống ở cột feature -> null (không phải 0).
 *  - eligible nhận true/false/1/0; thiếu cột thì coi là true.
 *  - Thiếu cột bắt buộc, giá trị không phải số, trùng ID, dòng thiếu cột: báo lỗi kèm dòng và cột.
 *  - Tối đa limits.max_customers_per_batch dòng.
 */

export interface CsvIssue {
  /** Số dòng trong file (dòng header = 1). null = lỗi của cả file. */
  line: number | null;
  column: string | null;
  value?: string;
  message: string;
}

export interface CsvParseResult {
  customers: InputCustomer[];
  errors: CsvIssue[];
  warnings: string[];
  header: string[];
  /** Số dòng dữ liệu (không tính header và dòng trống). */
  rowCount: number;
  eligibleCount: number;
  hasEligibleColumn: boolean;
  ignoredColumns: string[];
  missingOptionalFeatures: string[];
}

const NUMBER_RE = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?$/;
const MAX_ID_LENGTH = 128;

/** Chuỗi -> số hữu hạn hoặc null (ô trống). Trả về ok=false nếu không phải số. */
export function parseFeatureValue(raw: string): { ok: true; value: number | null } | { ok: false } {
  const text = raw.trim();
  if (text === '') return { ok: true, value: null };
  if (!NUMBER_RE.test(text)) return { ok: false };
  const value = Number(text);
  if (!Number.isFinite(value)) return { ok: false };
  return { ok: true, value };
}

/** true/false/1/0 (không phân biệt hoa thường, để nhận cả TRUE/FALSE do Excel xuất ra). */
export function parseEligible(raw: string): boolean | undefined {
  const text = raw.trim().toLowerCase();
  if (text === 'true' || text === '1') return true;
  if (text === 'false' || text === '0') return false;
  return undefined;
}

function isBlankRow(row: string[]): boolean {
  return row.every((cell) => cell.trim() === '');
}

export function parseCandidatesCsv(text: string, features: FeatureSpec[], maxRows: number): CsvParseResult {
  const result: CsvParseResult = {
    customers: [],
    errors: [],
    warnings: [],
    header: [],
    rowCount: 0,
    eligibleCount: 0,
    hasEligibleColumn: false,
    ignoredColumns: [],
    missingOptionalFeatures: [],
  };

  // dynamicTyping: false => mọi ô là chuỗi; tự chuyển các cột feature sang số bên dưới.
  const parsed = Papa.parse<string[]>(text, {
    header: false,
    dynamicTyping: false,
    skipEmptyLines: false,
    delimiter: ',',
  });

  for (const e of parsed.errors) {
    if (e.type === 'Quotes') {
      result.errors.push({
        line: typeof e.row === 'number' ? e.row + 1 : null,
        column: null,
        message: `Lỗi dấu ngoặc kép trong CSV: ${e.message}`,
      });
    }
  }

  const rows = parsed.data;
  if (rows.length === 0 || isBlankRow(rows[0] ?? [])) {
    result.errors.push({ line: null, column: null, message: 'File rỗng hoặc không có dòng header.' });
    return result;
  }

  // ---- Header
  const header = rows[0].map((cell, i) => (i === 0 ? cell.replace(/^﻿/, '') : cell).trim());
  result.header = header;

  if (header.length === 1 && header[0].includes(';')) {
    result.errors.push({
      line: 1,
      column: null,
      message: 'File có vẻ dùng dấu chấm phẩy (;) làm phân cách. Hãy lưu lại dạng CSV dùng dấu phẩy (,).',
    });
    return result;
  }

  const seenHeader = new Map<string, number>();
  header.forEach((name, i) => {
    if (name === '') {
      result.errors.push({ line: 1, column: `cột thứ ${i + 1}`, message: 'Tên cột bị trống.' });
    } else if (seenHeader.has(name)) {
      result.errors.push({ line: 1, column: name, message: 'Tên cột bị lặp lại.' });
    } else {
      seenHeader.set(name, i);
    }
  });

  const idIndex = seenHeader.get('customer_id');
  if (idIndex === undefined) {
    result.errors.push({ line: 1, column: 'customer_id', message: 'Thiếu cột bắt buộc customer_id.' });
  }
  const eligibleIndex = seenHeader.get('eligible');
  result.hasEligibleColumn = eligibleIndex !== undefined;

  const featureColumns: { name: string; index: number }[] = [];
  for (const spec of features) {
    const index = seenHeader.get(spec.name);
    if (index === undefined) {
      if (spec.required) {
        result.errors.push({ line: 1, column: spec.name, message: `Thiếu cột feature bắt buộc ${spec.name}.` });
      } else {
        result.missingOptionalFeatures.push(spec.name);
      }
    } else {
      featureColumns.push({ name: spec.name, index });
    }
  }

  const known = new Set(['customer_id', 'eligible', ...features.map((f) => f.name)]);
  result.ignoredColumns = header.filter((name) => name !== '' && !known.has(name));

  if (result.errors.length > 0 || idIndex === undefined) return result;

  // ---- Các dòng dữ liệu
  const firstLineOfId = new Map<string, number>();
  let blankRows = 0;
  let paddedIds = 0;

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    const line = i + 1;
    if (isBlankRow(row)) {
      // Dòng trống cuối file (do xuống dòng ở cuối) là bình thường, không cần báo.
      if (i < rows.length - 1) blankRows++;
      continue;
    }
    result.rowCount++;

    if (row.length !== header.length) {
      result.errors.push({
        line,
        column: null,
        message:
          row.length < header.length
            ? `Dòng thiếu cột: có ${row.length} cột, header có ${header.length} cột.`
            : `Dòng thừa cột: có ${row.length} cột, header có ${header.length} cột.`,
      });
      continue;
    }

    let rowHasError = false;
    const customerId = row[idIndex]; // giữ nguyên, KHÔNG trim
    if (customerId === '') {
      result.errors.push({ line, column: 'customer_id', message: 'customer_id bị trống.' });
      rowHasError = true;
    } else if (customerId.length > MAX_ID_LENGTH) {
      result.errors.push({
        line,
        column: 'customer_id',
        value: customerId.slice(0, 40) + '…',
        message: `customer_id dài quá ${MAX_ID_LENGTH} ký tự.`,
      });
      rowHasError = true;
    } else {
      const firstLine = firstLineOfId.get(customerId);
      if (firstLine !== undefined) {
        result.errors.push({
          line,
          column: 'customer_id',
          value: customerId,
          message: `Trùng customer_id với dòng ${firstLine}.`,
        });
        rowHasError = true;
      } else {
        firstLineOfId.set(customerId, line);
      }
      if (customerId !== customerId.trim()) paddedIds++;
    }

    let eligible = true;
    if (eligibleIndex !== undefined) {
      const parsedEligible = parseEligible(row[eligibleIndex]);
      if (parsedEligible === undefined) {
        result.errors.push({
          line,
          column: 'eligible',
          value: row[eligibleIndex],
          message: 'eligible phải là true, false, 1 hoặc 0.',
        });
        rowHasError = true;
      } else {
        eligible = parsedEligible;
      }
    }

    const featureMap: Record<string, number | null> = {};
    for (const { name, index } of featureColumns) {
      const cell = row[index];
      const value = parseFeatureValue(cell);
      if (!value.ok) {
        result.errors.push({ line, column: name, value: cell, message: 'Giá trị không phải số.' });
        rowHasError = true;
      } else {
        featureMap[name] = value.value;
      }
    }

    if (!rowHasError) {
      result.customers.push({ customer_id: customerId, eligible, features: featureMap });
      if (eligible) result.eligibleCount++;
    }
  }

  if (result.rowCount === 0) {
    result.errors.push({ line: null, column: null, message: 'File không có dòng dữ liệu khách hàng nào.' });
  }
  if (result.rowCount > maxRows) {
    result.errors.unshift({
      line: null,
      column: null,
      message: `File có ${result.rowCount} dòng khách hàng, vượt giới hạn ${maxRows} dòng mỗi lần nhập.`,
    });
  }

  if (blankRows > 0) result.warnings.push(`Đã bỏ qua ${blankRows} dòng trống.`);
  if (!result.hasEligibleColumn) result.warnings.push('File không có cột eligible: mọi khách được coi là đủ điều kiện.');
  if (result.ignoredColumns.length > 0) {
    result.warnings.push(`Các cột không thuộc danh sách feature sẽ bị bỏ qua: ${result.ignoredColumns.join(', ')}.`);
  }
  if (result.missingOptionalFeatures.length > 0) {
    result.warnings.push(
      `File không có cột feature tùy chọn: ${result.missingOptionalFeatures.join(', ')} (Model tự xử lý).`,
    );
  }
  if (paddedIds > 0) {
    result.warnings.push(`${paddedIds} customer_id có khoảng trắng ở đầu hoặc cuối; hệ thống giữ nguyên từng ký tự.`);
  }

  return result;
}

/** Header mẫu dựng từ /config (dùng cho nút "Tải file mẫu"). */
export function templateHeader(features: FeatureSpec[]): string {
  return ['customer_id', 'eligible', ...features.map((f) => f.name)].join(',');
}
