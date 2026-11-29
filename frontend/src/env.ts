/**
 * Cấu hình đọc từ biến môi trường lúc build (Vite gắn giá trị VITE_* vào code khi build,
 * vì vậy trong Dockerfile phải truyền dưới dạng build arg - mục D2).
 */
const rawBase = import.meta.env.VITE_API_BASE_URL ?? 'http://localhost:8080';

/** Ví dụ: http://localhost:8080 (không có dấu / ở cuối). */
export const API_BASE_URL = String(rawBase).replace(/\/+$/, '');

/** Tiền tố API của Backend (mục A5). */
export const API_PREFIX = '/api/v1';

/** true khi chạy `npm run dev:mock`: request được Backend giả (MSW) trả lời. */
export const USE_MOCK = import.meta.env.VITE_USE_MOCK === 'true';
