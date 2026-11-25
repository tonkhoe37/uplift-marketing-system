import { CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Scatter, ScatterChart, Tooltip, XAxis, YAxis, ZAxis } from 'recharts';
import { INK, SERIES } from '../../lib/colors';
import { fmtNum, fmtScore } from '../../lib/format';

export type CompareGroup = 'both' | 'response' | 'uplift' | 'none';

export interface ComparePoint {
  customer_id: string;
  x: number; // p_control
  y: number; // p_treated
  score: number | null; // điểm uplift do Backend/Model trả về
  group: CompareGroup;
  responseRank: number | null;
  upliftRank: number | null;
}

export const GROUP_META: Record<CompareGroup, { label: string; color: string; r: number }> = {
  both: { label: 'Cả hai cùng chọn', color: SERIES.aqua, r: 3.5 },
  response: { label: 'Chỉ Response chọn', color: SERIES.blue, r: 3.5 },
  uplift: { label: 'Chỉ Uplift chọn', color: SERIES.orange, r: 3.5 },
  none: { label: 'Không ai chọn', color: SERIES.lightGray, r: 2.5 },
};

/** Thứ tự vẽ: nhóm "không ai chọn" ở dưới cùng để không che các nhóm quan trọng. */
const DRAW_ORDER: CompareGroup[] = ['none', 'response', 'uplift', 'both'];

interface DotProps {
  cx?: number;
  cy?: number;
}

function makeDot(color: string, r: number) {
  // Vòng trong suốt bán kính 7px giúp rê chuột dễ trúng; viền trắng 1px tách các chấm chồng nhau.
  return function Dot({ cx, cy }: DotProps) {
    if (cx === undefined || cy === undefined) return <g />;
    return (
      <g>
        <circle cx={cx} cy={cy} r={7} fill="transparent" />
        <circle cx={cx} cy={cy} r={r} fill={color} stroke="#ffffff" strokeWidth={1} />
      </g>
    );
  };
}

function TooltipBox({ active, payload }: { active?: boolean; payload?: { payload: ComparePoint }[] }) {
  if (!active || !payload?.length) return null;
  const p = payload[0].payload;
  return (
    <div style={{ background: '#fff', border: `1px solid ${INK.grid}`, borderRadius: 8, padding: '8px 12px', fontSize: 13, boxShadow: '0 4px 14px rgba(20,26,46,0.08)' }}>
      <div style={{ fontWeight: 600, marginBottom: 4, whiteSpace: 'pre' }}>{p.customer_id}</div>
      <div>
        <span className="legend-dot" style={{ background: GROUP_META[p.group].color }} />
        {GROUP_META[p.group].label}
      </div>
      <div>Nếu không tặng (p_control): {fmtScore(p.x)}</div>
      <div>Nếu được tặng (p_treated): {fmtScore(p.y)}</div>
      <div>Uplift dự đoán: {fmtScore(p.score)}</div>
      {p.responseRank !== null && <div>Hạng ở Response: {p.responseRank}</div>}
      {p.upliftRank !== null && <div>Hạng ở Uplift: {p.upliftRank}</div>}
    </div>
  );
}

export function CompareScatter({ points }: { points: ComparePoint[] }) {
  // Hai trục cùng thang để đường chéo y = x nằm đúng 45 độ.
  const maxValue = points.reduce((m, p) => Math.max(m, p.x, p.y), 0);
  const axisMax = Math.min(1, Math.max(0.05, Math.ceil((maxValue * 1.05) / 0.05) * 0.05));
  const ticks = Array.from({ length: Math.round(axisMax / 0.05) + 1 }, (_, i) => +(i * 0.05).toFixed(2)).filter(
    (_, i, arr) => arr.length <= 11 || i % 2 === 0,
  );

  return (
    <ResponsiveContainer width="100%" height={540}>
      <ScatterChart margin={{ top: 12, right: 24, bottom: 36, left: 12 }}>
        <CartesianGrid stroke={INK.grid} />
        <XAxis
          type="number"
          dataKey="x"
          domain={[0, axisMax]}
          ticks={ticks}
          tickFormatter={(v: number) => fmtNum(v, 2)}
          stroke={INK.axis}
          tick={{ fill: INK.secondary, fontSize: 12 }}
          label={{ value: 'Khả năng mua nếu KHÔNG được tặng (p_control)', position: 'insideBottom', offset: -18, fill: INK.secondary, fontSize: 13 }}
        />
        <YAxis
          type="number"
          dataKey="y"
          domain={[0, axisMax]}
          ticks={ticks}
          tickFormatter={(v: number) => fmtNum(v, 2)}
          stroke={INK.axis}
          tick={{ fill: INK.secondary, fontSize: 12 }}
          width={64}
          label={{ value: 'Khả năng mua nếu được tặng (p_treated)', angle: -90, position: 'insideLeft', offset: 4, fill: INK.secondary, fontSize: 13, style: { textAnchor: 'middle' } }}
        />
        <ZAxis range={[60, 60]} />
        <ReferenceLine
          segment={[
            { x: 0, y: 0 },
            { x: axisMax, y: axisMax },
          ]}
          stroke={INK.muted}
          strokeDasharray="5 4"
          strokeWidth={1.5}
          label={{ value: 'y = x (ưu đãi không làm thay đổi)', position: 'insideTopRight', fill: INK.muted, fontSize: 12 }}
        />
        <Tooltip content={<TooltipBox />} cursor={{ stroke: INK.axis, strokeDasharray: '3 3' }} />
        <Legend verticalAlign="top" height={36} iconType="circle" formatter={(value: string) => <span style={{ color: INK.primary }}>{value}</span>} />
        {DRAW_ORDER.map((g) => (
          <Scatter
            key={g}
            name={`${GROUP_META[g].label} (${points.filter((p) => p.group === g).length})`}
            data={points.filter((p) => p.group === g)}
            fill={GROUP_META[g].color}
            shape={makeDot(GROUP_META[g].color, GROUP_META[g].r)}
            isAnimationActive={false}
          />
        ))}
      </ScatterChart>
    </ResponsiveContainer>
  );
}
