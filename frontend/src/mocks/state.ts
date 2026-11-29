/**
 * Các công tắc của Backend giả, chỉnh trong bảng "Backend giả" (góc dưới phải, chỉ hiện khi chạy dev:mock).
 * Dùng để tự kiểm tra các mục D3: 3 trạng thái trang Đánh giá, model chưa sẵn sàng, lỗi 503...
 */
export type EvalMode = 'completed' | 'pending' | 'failed';
export type FailMode = 'none' | 'MODEL_NOT_READY' | 'MODEL_TIMEOUT' | 'MODEL_BAD_RESPONSE';

export interface MockSettings {
  modelReady: boolean;
  evalMode: EvalMode;
  failMode: FailMode;
  latencyMs: number;
}

const STORAGE_KEY = 'nhom14.mockSettings';
const DEFAULTS: MockSettings = { modelReady: true, evalMode: 'completed', failMode: 'none', latencyMs: 250 };

function load(): MockSettings {
  try {
    const raw = globalThis.localStorage?.getItem(STORAGE_KEY);
    if (raw) return { ...DEFAULTS, ...(JSON.parse(raw) as Partial<MockSettings>) };
  } catch {
    /* localStorage không dùng được: dùng mặc định */
  }
  return { ...DEFAULTS };
}

let settings: MockSettings = load();
const listeners = new Set<() => void>();

export function getMockSettings(): MockSettings {
  return settings;
}

export function updateMockSettings(patch: Partial<MockSettings>): void {
  settings = { ...settings, ...patch };
  try {
    globalThis.localStorage?.setItem(STORAGE_KEY, JSON.stringify(settings));
  } catch {
    /* bỏ qua */
  }
  listeners.forEach((listener) => listener());
}

export function resetMockSettings(): void {
  updateMockSettings({ ...DEFAULTS });
}

export function subscribeMockSettings(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
