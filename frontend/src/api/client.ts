import { API_BASE_URL, API_PREFIX } from '../env';
import type { ApiErrorBody } from './types';

/**
 * Lỗi đã chuẩn hóa từ Backend. Frontend xử lý dựa vào `status` và `code`,
 * KHÔNG dựa vào `message` (mục D2 - Xử lý lỗi).
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details: Record<string, unknown> = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Mã lỗi riêng của Frontend khi không kết nối được Backend (không có trong mục A6). */
export const NETWORK_ERROR = 'NETWORK_ERROR';

function isErrorBody(value: unknown): value is ApiErrorBody {
  if (typeof value !== 'object' || value === null) return false;
  const err = (value as { error?: unknown }).error;
  return (
    typeof err === 'object' &&
    err !== null &&
    typeof (err as { code?: unknown }).code === 'string' &&
    typeof (err as { message?: unknown }).message === 'string'
  );
}

/** Đọc body lỗi theo envelope ở mục A4; nếu Backend trả sai dạng thì tạo lỗi chung theo HTTP status. */
export async function toApiError(res: Response): Promise<ApiError> {
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  if (isErrorBody(payload)) {
    const details =
      typeof payload.error.details === 'object' && payload.error.details !== null ? payload.error.details : {};
    return new ApiError(res.status, payload.error.code, payload.error.message, details);
  }
  return new ApiError(res.status, `HTTP_${res.status}`, `Backend trả về lỗi HTTP ${res.status}.`);
}

export function buildUrl(path: string, query?: Record<string, string | undefined>): string {
  const url = `${API_BASE_URL}${API_PREFIX}${path}`;
  if (!query) return url;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value !== undefined && value !== '') params.set(key, value);
  }
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

async function safeFetch(url: string, init: RequestInit): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch {
    throw new ApiError(
      0,
      NETWORK_ERROR,
      `Không kết nối được tới Backend (${API_BASE_URL}). Kiểm tra Backend đã chạy và CORS cho phép http://localhost:5173.`,
    );
  }
}

/** Gọi API trả về JSON. Mọi status ngoài 2xx đều ném ApiError. */
export async function requestJson<T>(
  method: 'GET' | 'POST',
  path: string,
  options: { body?: unknown; query?: Record<string, string | undefined> } = {},
): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  const init: RequestInit = { method, headers };
  if (options.body !== undefined) {
    headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(options.body);
  }
  const res = await safeFetch(buildUrl(path, options.query), init);
  if (!res.ok) throw await toApiError(res);
  return (await res.json()) as T;
}

/** Gọi API trả về file (CSV). */
export async function requestBlob(
  path: string,
  query?: Record<string, string | undefined>,
): Promise<{ blob: Blob; filename: string | null }> {
  const res = await safeFetch(buildUrl(path, query), { method: 'GET', headers: { Accept: 'text/csv' } });
  if (!res.ok) throw await toApiError(res);
  const blob = await res.blob();
  return { blob, filename: filenameFromDisposition(res.headers.get('Content-Disposition')) };
}

export function filenameFromDisposition(header: string | null): string | null {
  if (!header) return null;
  const star = /filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i.exec(header);
  if (star) {
    try {
      return decodeURIComponent(star[1].trim().replace(/^"|"$/g, ''));
    } catch {
      /* bỏ qua, thử dạng thường */
    }
  }
  const plain = /filename\s*=\s*"?([^";]+)"?/i.exec(header);
  return plain ? plain[1].trim() : null;
}
