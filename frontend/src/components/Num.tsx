import { Tooltip } from 'antd';
import { DASH, fmtScore, rawNumber } from '../lib/format';

/** Hiển thị số đã làm tròn; rê chuột để xem giá trị đầy đủ (dữ liệu gốc không bị làm tròn). */
export function Score({ value, digits = 4 }: { value: number | null | undefined; digits?: number }) {
  if (value === null || value === undefined) return <span className="null-cell">{DASH}</span>;
  return (
    <Tooltip title={`Giá trị đầy đủ: ${rawNumber(value)}`} mouseEnterDelay={0.4}>
      <span className="num">{fmtScore(value, digits)}</span>
    </Tooltip>
  );
}
