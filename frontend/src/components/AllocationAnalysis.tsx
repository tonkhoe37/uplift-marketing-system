import { Card, Col, Descriptions, InputNumber, Row, Statistic } from 'antd';
import { useState } from 'react';
import { useConfig } from '../context/ConfigContext';
import { SERIES, INK, methodColor } from '../lib/colors';
import {
  Bar,
  BarChart,
  Cell,
  Line,
  LineChart,
  CartesianGrid,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import type { Allocation, Reason } from '../api/types';
import { fmtInt, fmtNum } from '../lib/format';
import { REASON_LABEL } from '../lib/labels';
import { analyzeAllocation } from '../lib/allocationAnalysis';

export function AllocationAnalysis({ allocation: a }: { allocation: Allocation }) {
  const { config } = useConfig();
  const maxK = Math.max(a.k_effective, config?.limits.max_k ?? a.k_effective);
  const [k, setK] = useState(a.k_effective);
  const analysis = analyzeAllocation(a, k);
  return (
    <div className="section-gap">
      <Card title="Căn cứ lựa chọn khách hàng">
        <Row gutter={[16, 16]}>
          {(Object.keys(analysis.reasons) as Reason[])
            .filter((reason) => a.method === 'uplift' || reason !== 'score_not_positive')
            .map((reason) => (
              <Col xs={12} lg={6} key={reason}>
                <Statistic
                  groupSeparator="."
                  decimalSeparator=","
                  title={REASON_LABEL[reason]}
                  value={analysis.reasons[reason]}
                />
              </Col>
            ))}
        </Row>
      </Card>
      {a.method === 'uplift' && (
        <Card title="Phân bố uplift dự đoán">
          <ResponsiveContainer width="100%" height={250}>
            <BarChart data={analysis.histogram}>
              <CartesianGrid vertical={false} strokeDasharray="3 3" />
              <XAxis dataKey="label" tick={{ fontSize: 11 }} />
              <YAxis allowDecimals={false} />
              <Tooltip formatter={(v: number) => [fmtInt(v), 'Khách hàng']} />
              <Bar dataKey="count" isAnimationActive={false}>{analysis.histogram.map((b) => <Cell key={b.label} fill={b.sign === 'positive' ? methodColor(a.method, a.variant) : b.sign === 'zero' ? INK.muted : SERIES.lightGray} />)}</Bar>
            </BarChart>
          </ResponsiveContainer>
          <div className="hint">
            Trục ngang: uplift dự đoán (điểm %), các khoảng rộng 5 điểm % (riêng điểm 0 được tách riêng nếu có); màu phương pháp là uplift dương, xám nhạt là âm, xám đậm là bằng 0. Chỉ gồm khách đủ điều kiện có
            điểm dự đoán. Số khách mua tăng thêm kỳ vọng của danh sách hiện tại: {fmtNum(analysis.expected, 2)} (tổng
            uplift dự đoán, không phải Incremental@K thực nghiệm).
          </div>
        </Card>
      )}
      <Card title="Mô phỏng hạn mức trên điểm đã lưu">
        <p className="hint">
          Thay đổi K để xem số khách có thể chọn. Không thay đổi kết quả đã lưu, không gọi lại mô hình.
        </p>
        <label>Hạn mức mô phỏng: </label>
        <InputNumber
          min={0}
          max={maxK}
          precision={0}
          value={k}
          onChange={(v) => {
            if (v !== null) setK(Math.max(0, Math.min(maxK, Math.floor(v))));
          }}
        />
        <Row gutter={[16, 16]} style={{ marginTop: 16 }}>
          <Col xs={12} md={8}>
            <Statistic groupSeparator="." decimalSeparator="," title="Có thể chọn" value={analysis.simulatedCount} />
          </Col>
          <Col xs={12} md={8}>
            <Statistic groupSeparator="." decimalSeparator="," title="Suất chưa sử dụng" value={analysis.unused} />
          </Col>
          {a.method === 'uplift' && (
            <Col xs={24} md={8}>
              <Statistic
                groupSeparator="."
                decimalSeparator=","
                title="Khách mua tăng thêm kỳ vọng"
                value={analysis.simulatedExpected ?? 0}
                precision={2}
              />
            </Col>
          )}
        </Row>
        <p className="hint">
          Suất vượt số khách đủ điều kiện: {fmtInt(analysis.unusedCapacity)}.{' '}
          {a.method === 'uplift' && `Suất còn thiếu do không đủ uplift dương: ${fmtInt(analysis.unusedByScore)}.`}
        </p>
        {a.method === 'uplift' && (
          <>
            <p>
              Uplift trung bình:{' '}
              {analysis.simulatedAverage === null ? '—' : `${fmtNum(analysis.simulatedAverage * 100, 2)} điểm %`} · Điểm
              thấp nhất trong nhóm chọn:{' '}
              {analysis.simulatedCutoff === null ? '—' : `${fmtNum(analysis.simulatedCutoff * 100, 2)} điểm %`}
            </p>
            <ResponsiveContainer width="100%" height={220}>
              <LineChart data={analysis.curve}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="k" type="number" domain={[0, 'dataMax']} />
                <YAxis />
                <Tooltip formatter={(v: number) => [fmtNum(v, 2), 'Khách mua tăng thêm kỳ vọng']} />
                <ReferenceLine x={k} stroke="#888" strokeDasharray="4 4" />
                <Line dataKey="expected" stroke={methodColor(a.method, a.variant)} dot={false} />
              </LineChart>
            </ResponsiveContainer>
            <div className="hint">
              Tổng uplift dự đoán theo số suất mục tiêu; không phải đánh giá IPW hoặc tối ưu lợi nhuận.
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

export function CustomerExplanation({ allocation: a, customerId }: { allocation: Allocation; customerId: string }) {
  const c = a.all_customers.find((x) => x.customer_id === customerId);
  if (!c) return null;
  const pct = (v: number | null) => (v === null ? '—' : `${fmtNum(v * 100, 2)}%`);
  return (
    <Descriptions
      column={1}
      items={[
        { key: 'id', label: 'Mã khách hàng', children: c.customer_id },
        { key: 'eligible', label: 'Đủ điều kiện', children: c.eligible ? 'Có' : 'Không' },
        { key: 'rank', label: 'Thứ hạng', children: c.rank ?? '—' },
        { key: 'reason', label: 'Căn cứ quyết định', children: REASON_LABEL[c.reason] },
        ...(a.method === 'uplift'
          ? [
              { key: 'p0', label: 'Xác suất mua dự đoán nếu không can thiệp', children: pct(c.p_control) },
              { key: 'p1', label: 'Xác suất mua dự đoán nếu can thiệp', children: pct(c.p_treated) },
              {
                key: 'uplift',
                label: 'Uplift dự đoán',
                children: c.score === null ? '—' : `${fmtNum(c.score * 100, 2)} điểm %`,
              },
            ]
          : [
              {
                key: 'score',
                label: a.method === 'response' ? 'Xác suất mua dự đoán' : 'Điểm ngẫu nhiên',
                children: a.method === 'response' ? pct(c.score) : fmtNum(c.score, 4),
              },
            ]),
      ]}
    />
  );
}
