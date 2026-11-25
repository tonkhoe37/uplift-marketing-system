import { Tag } from 'antd';
import type { Method, ResolvedVariant } from '../api/types';
import { methodColor } from '../lib/colors';
import { methodLabel } from '../lib/labels';

/** Nhãn phương pháp: chấm màu (cùng màu với biểu đồ) + tên. */
export function MethodTag({ method, variant }: { method: Method; variant?: ResolvedVariant | null }) {
  return (
    <Tag bordered={false} style={{ background: '#f2f3f7', color: '#1d2433', marginInlineEnd: 0 }}>
      <span className="legend-dot" style={{ background: methodColor(method, variant ?? null) }} />
      {methodLabel(method, variant ?? null)}
    </Tag>
  );
}
