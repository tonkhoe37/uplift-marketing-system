import {
  Bar,
  BarChart,
  CartesianGrid,
  ErrorBar,
  Legend,
  Line,
  LineChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { EvaluationRow, QiniCurve, UpliftCalibration } from '../../api/types';
import { INK, methodColor, tint } from '../../lib/colors';
import { fmtNum, fmtRange, fmtRatioPct, fmtScore } from '../../lib/format';
import { methodLabel, VARIANT_LABEL } from '../../lib/labels';

/** Các biểu đồ trang Đánh giá. Chỉ VẼ số liệu Model đã tính sẵn, không tính thêm chỉ số. */

const seriesKey = (method: string, variant: string | null) => `${method}__${variant ?? 'none'}`;

export const Y_UNIT_LABEL: Record<string, string> = {
  incremental_conversions: 'Khách mua tăng thêm ước tính',
};

const axisTick = { fill: INK.secondary, fontSize: 12 };
const tooltipStyle = {
  contentStyle: { borderRadius: 8, borderColor: INK.grid, fontSize: 13 },
  labelStyle: { fontWeight: 600, color: INK.primary },
};

// ------------------------------------------------------------------ Qini
export function QiniChart({ curves, kPrimary }: { curves: QiniCurve[]; kPrimary: number | null }) {
  const xs = Array.from(new Set(curves.flatMap((c) => c.x_pct))).sort((a, b) => a - b);
  const data = xs.map((x) => {
    const row: Record<string, number | null> = { x };
    for (const c of curves) {
      const i = c.x_pct.indexOf(x);
      row[seriesKey(c.method, c.variant)] = i >= 0 ? c.y[i] : null;
    }
    return row;
  });
  const unit = curves[0]?.y_unit ?? '';

  return (
    <ResponsiveContainer width="100%" height={400}>
      <LineChart data={data} margin={{ top: 8, right: 24, bottom: 28, left: 8 }}>
        <CartesianGrid vertical={false} stroke={INK.grid} />
        <XAxis
          dataKey="x"
          type="number"
          domain={[0, 100]}
          ticks={[0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 100]}
          tickFormatter={(v: number) => `${v}%`}
          stroke={INK.axis}
          tick={axisTick}
          label={{ value: '% khách được chọn (xếp theo điểm giảm dần)', position: 'insideBottom', offset: -16, fill: INK.secondary, fontSize: 13 }}
        />
        <YAxis
          stroke={INK.axis}
          tick={axisTick}
          tickFormatter={(v: number) => fmtNum(v, 0)}
          width={72}
          label={{ value: Y_UNIT_LABEL[unit] ?? unit, angle: -90, position: 'insideLeft', fill: INK.secondary, fontSize: 13, style: { textAnchor: 'middle' } }}
        />
        {kPrimary !== null && (
          <ReferenceLine x={kPrimary} stroke={INK.axis} label={{ value: `K chính ${kPrimary}%`, position: 'insideTopLeft', fill: INK.muted, fontSize: 12 }} />
        )}
        <Tooltip
          {...tooltipStyle}
          labelFormatter={(v) => `Chọn ${v}% khách`}
          formatter={(value: number, name: string) => [fmtNum(value, 2), name]}
        />
        <Legend verticalAlign="top" height={32} iconType="plainline" formatter={(value: string) => <span style={{ color: INK.primary }}>{value}</span>} />
        {curves.map((c) => (
          <Line
            key={seriesKey(c.method, c.variant)}
            type="linear"
            dataKey={seriesKey(c.method, c.variant)}
            name={methodLabel(c.method, c.variant)}
            stroke={methodColor(c.method, c.variant)}
            strokeWidth={2}
            strokeDasharray={c.method === 'random' ? '6 4' : undefined}
            dot={false}
            activeDot={{ r: 5, strokeWidth: 2, stroke: '#fff' }}
            connectNulls
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

// ------------------------------------------------------------------ Incremental@K theo từng mức K
export function IncrementalChart({ rows, kGrid }: { rows: EvaluationRow[]; kGrid: number[] }) {
  const policies: { method: EvaluationRow['method']; variant: EvaluationRow['variant'] }[] = [];
  for (const r of rows) {
    if (!policies.some((p) => p.method === r.method && p.variant === r.variant)) policies.push({ method: r.method, variant: r.variant });
  }
  const grid = kGrid.length ? kGrid : Array.from(new Set(rows.map((r) => r.target_k_pct)));
  const data = grid.map((k) => {
    const row: Record<string, number | string | [number, number] | null> = { k: `K = ${k}%` };
    for (const p of policies) {
      const r = rows.find((x) => x.target_k_pct === k && x.method === p.method && x.variant === p.variant);
      const key = seriesKey(p.method, p.variant);
      row[key] = r ? r.incremental_conversions_at_k : null;
      row[`${key}__err`] = r ? [r.incremental_conversions_at_k - r.ci95_lower, r.ci95_upper - r.incremental_conversions_at_k] : null;
      row[`${key}__ci`] = r ? fmtRange(r.ci95_lower, r.ci95_upper, 1) : null;
    }
    return row;
  });

  return (
    <ResponsiveContainer width="100%" height={360}>
      <BarChart data={data} margin={{ top: 8, right: 16, bottom: 8, left: 8 }} barGap={2} barCategoryGap="22%">
        <CartesianGrid vertical={false} stroke={INK.grid} />
        <XAxis dataKey="k" stroke={INK.axis} tick={axisTick} />
        <YAxis
          stroke={INK.axis}
          tick={axisTick}
          tickFormatter={(v: number) => fmtNum(v, 0)}
          width={72}
          label={{ value: 'Khách mua tăng thêm ước tính', angle: -90, position: 'insideLeft', fill: INK.secondary, fontSize: 13, style: { textAnchor: 'middle' } }}
        />
        <ReferenceLine y={0} stroke={INK.axis} />
        <Tooltip
          {...tooltipStyle}
          cursor={{ fill: 'rgba(57,73,171,0.06)' }}
          formatter={(value: number, name: string, item) => {
            const ci = (item.payload as Record<string, string>)[`${String(item.dataKey)}__ci`];
            return [`${fmtNum(value, 1)} (CI95: ${ci})`, name];
          }}
        />
        <Legend verticalAlign="top" height={32} iconType="circle" formatter={(value: string) => <span style={{ color: INK.primary }}>{value}</span>} />
        {policies.map((p) => {
          const key = seriesKey(p.method, p.variant);
          return (
            <Bar key={key} dataKey={key} name={methodLabel(p.method, p.variant)} fill={methodColor(p.method, p.variant)} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false}>
              <ErrorBar dataKey={`${key}__err`} width={6} strokeWidth={1.5} stroke={INK.secondary} direction="y" />
            </Bar>
          );
        })}
      </BarChart>
    </ResponsiveContainer>
  );
}

// ------------------------------------------------------------------ Calibration (mỗi variant một biểu đồ)
export function CalibrationChart({ calibration }: { calibration: UpliftCalibration }) {
  const color = methodColor('uplift', calibration.variant);
  const data = calibration.bins.map((b) => ({
    bin: String(b.bin),
    predicted: b.predicted_uplift_mean,
    observed: b.observed_uplift,
    observedErr: [b.observed_uplift - b.ci95_lower, b.ci95_upper - b.observed_uplift] as [number, number],
    ci: fmtRange(b.ci95_lower * 100, b.ci95_upper * 100, 2),
    n: `${b.n_treated} nhận / ${b.n_control} không nhận`,
  }));

  return (
    <ResponsiveContainer width="100%" height={320}>
      <BarChart data={data} margin={{ top: 8, right: 16, bottom: 28, left: 8 }} barGap={2} barCategoryGap="24%">
        <CartesianGrid vertical={false} stroke={INK.grid} />
        <XAxis
          dataKey="bin"
          stroke={INK.axis}
          tick={axisTick}
          label={{ value: `Nhóm theo điểm uplift dự đoán (1 = cao nhất), ${VARIANT_LABEL[calibration.variant]}`, position: 'insideBottom', offset: -16, fill: INK.secondary, fontSize: 13 }}
        />
        <YAxis stroke={INK.axis} tick={axisTick} tickFormatter={(v: number) => fmtRatioPct(v, 1)} width={64} domain={[(min: number) => Math.min(0, Math.floor((min * 1.1) / 0.05) * 0.05), (max: number) => Math.max(0, Math.ceil((max * 1.1) / 0.05) * 0.05)]} tickCount={6} allowDecimals />
        <ReferenceLine y={0} stroke={INK.muted} />
        <Tooltip
          {...tooltipStyle}
          cursor={{ fill: 'rgba(57,73,171,0.06)' }}
          labelFormatter={(v) => `Nhóm ${v}`}
          formatter={(value: number, name: string, item) => {
            const p = item.payload as (typeof data)[number];
            return name.startsWith('Thực tế')
              ? [`${fmtRatioPct(value, 2)} (CI95: ${p.ci}%; ${p.n})`, name]
              : [`${fmtRatioPct(value, 2)} (${fmtScore(value)})`, name];
          }}
        />
        <Legend verticalAlign="top" height={32} iconType="circle" formatter={(value: string) => <span style={{ color: INK.primary }}>{value}</span>} />
        <Bar dataKey="predicted" name="Dự đoán (trung bình điểm uplift)" fill={tint(color, 0.55)} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false} />
        <Bar dataKey="observed" name="Thực tế (tỷ lệ mua T − C)" fill={color} radius={[4, 4, 0, 0]} maxBarSize={22} isAnimationActive={false}>
          <ErrorBar dataKey="observedErr" width={5} strokeWidth={1.5} stroke={INK.secondary} direction="y" />
        </Bar>
      </BarChart>
    </ResponsiveContainer>
  );
}
