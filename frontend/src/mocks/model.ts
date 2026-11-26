import type { FeatureMap, FeatureSpec, ResolvedVariant } from '../api/types';

/**
 * Model GIẢ (chỉ dùng trong Backend giả). Không phải mô hình thật, mọi kết quả có mock: true.
 *  - random: đúng công thức ở mục B2 (sha256), để kết quả trùng với Model thật.
 *  - response / uplift: một hàm cố định theo feature, đủ để giao diện có dữ liệu hợp lý.
 */

/** score = int(sha256(f"{seed}:{customer_id}").hexdigest()[:13], 16) / 16**13 */
export async function randomScore(seed: number, customerId: string): Promise<number> {
  const data = new TextEncoder().encode(`${seed}:${customerId}`);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', data);
  const hex = Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
  return parseInt(hex.slice(0, 13), 16) / 16 ** 13;
}

const sigmoid = (z: number) => 1 / (1 + Math.exp(-z));

/** Lấy feature theo THỨ TỰ trong /v1/info (không viết cứng tên), null -> 0 (giả lập imputer). */
function vector(features: FeatureMap, specs: FeatureSpec[]): number[] {
  return specs.map((spec) => {
    const v = features[spec.name];
    return typeof v === 'number' && Number.isFinite(v) ? v : 0;
  });
}

export interface MockProbabilities {
  pTreated: number;
  pControl: number;
}

export function mockProbabilities(
  features: FeatureMap,
  specs: FeatureSpec[],
  variant: ResolvedVariant,
): MockProbabilities {
  const x = vector(features, specs);
  const g = (i: number) => x[i] ?? 0;
  // Khả năng mua sẵn có (không cần ưu đãi)
  const base = -1.35 + 0.7 * g(0) + 0.45 * g(1) - 0.3 * g(2) + 0.2 * g(6);
  // Tác động của ưu đãi: người vốn đã định mua (g(0) cao) được tác động ít hơn
  let tau = 0.12 + 0.42 * g(3) - 0.3 * g(4) + 0.22 * g(5) - 0.28 * g(0);
  if (variant === 's_learner') tau = 0.85 * tau + 0.06 * g(7) - 0.02;
  return { pControl: sigmoid(base), pTreated: sigmoid(base + tau) };
}

/** Response model học trên nhóm T=1 nên ước lượng P(mua | X, T=1). */
export function mockResponseScore(features: FeatureMap, specs: FeatureSpec[]): number {
  return mockProbabilities(features, specs, 't_learner').pTreated;
}
