import { INK, SERIES, STATUS } from '../lib/colors';

interface Props {
  contribution: number;
  contactCost: number;
  discountCost: number;
  net: number;
  format: (value: number) => string;
}

/** Waterfall mô tả các thành phần đã tính; không thực hiện lựa chọn K hay ước lượng lại. */
export function ProfitWaterfall({ contribution, contactCost, discountCost, net, format }: Props) {
  const afterContact = contribution - contactCost;
  const stages = [
    { name: ['Lợi nhuận', 'đóng góp'], start: 0, end: contribution, amount: contribution },
    { name: ['Chi phí', 'liên lạc'], start: contribution, end: afterContact, amount: -contactCost },
    { name: ['Chi phí', 'giảm giá'], start: afterContact, end: net, amount: -discountCost },
    { name: ['Lợi nhuận', 'ròng'], start: 0, end: net, amount: net },
  ];
  const values = stages.flatMap((s) => [s.start, s.end]);
  const low = Math.min(0, ...values), high = Math.max(0, ...values);
  const padding = Math.max(high - low, 1) * 0.22;
  const y = (value: number) => 24 + ((high + padding - value) / (high - low + 2 * padding)) * 178;
  const x = (i: number) => 115 + i * 142;
  return (
    <div style={{ overflowX: 'auto', marginBottom: 12 }}>
      <svg viewBox="0 0 640 255" style={{ width: '100%', minWidth: 460, maxWidth: 800, display: 'block', margin: '0 auto' }} role="img" aria-label="Cấu thành lợi nhuận tăng thêm ròng: lợi nhuận đóng góp trừ chi phí liên lạc và chi phí giảm giá">
        <line x1={46} x2={626} y1={y(0)} y2={y(0)} stroke={INK.axis} strokeDasharray="4 3" />
        <text x={38} y={y(0) + 4} textAnchor="end" fontSize={11} fill={INK.secondary}>0 đ</text>
        {stages.map((s, i) => {
          const top = Math.min(y(s.start), y(s.end));
          const bottom = Math.max(y(s.start), y(s.end));
          const color = s.amount < 0 ? STATUS.critical : i === 3 ? SERIES.blue : SERIES.aqua;
          return (
            <g key={i}>
              {i < 3 && <line x1={x(i) + 37} x2={x(i + 1) - 37} y1={y(s.end)} y2={y(s.end)} stroke={INK.muted} strokeDasharray="4 3" />}
              {s.start === s.end ? (
                <line x1={x(i) - 37} x2={x(i) + 37} y1={y(s.end)} y2={y(s.end)} stroke={color} strokeWidth={2} />
              ) : (
                <rect x={x(i) - 37} y={top} width={74} height={bottom - top} rx={2} fill={color} />
              )}
              <text x={x(i)} y={s.amount < 0 ? bottom + 15 : top - 7} textAnchor="middle" fontSize={12} fontWeight={600} fill={INK.primary}>{s.amount > 0 && i < 3 ? '+' : ''}{format(s.amount)}</text>
              <text x={x(i)} y={232} textAnchor="middle" fontSize={12} fill={INK.secondary}>{s.name[0]}</text>
              <text x={x(i)} y={247} textAnchor="middle" fontSize={12} fill={INK.secondary}>{s.name[1]}</text>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
