import { Card, Col, Row, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { Bar, BarChart, CartesianGrid, Legend, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import type { SegmentFeature, SegmentGroup, SegmentProfile } from '../api/types';
import { INK, methodColor, SERIES } from '../lib/colors';
import { fmtInt, fmtNum, fmtRatioPct, fmtSigned } from '../lib/format';
import { FEATURE_LABEL, methodLabel } from '../lib/labels';
import { ChartCard } from './ChartCard';

const TOP_N = 8;

function groupColor(key: SegmentGroup['key'], variant: SegmentProfile['uplift_variant']): string {
  if (key === 'response') return methodColor('response', null);
  if (key === 'uplift') return methodColor('uplift', variant);
  return SERIES.gray;
}

/** Điểm phần trăm có dấu, vd +10,9 điểm %. */
function fmtPp(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '—';
  return `${fmtSigned(v * 100, 1)} điểm %`;
}

function GroupCard({ g, variant }: { g: SegmentGroup; variant: SegmentProfile['uplift_variant'] }) {
  const color = groupColor(g.key, variant);
  return (
    <Card size="small" style={{ height: '100%', borderTop: `3px solid ${color}` }}>
      <div style={{ fontWeight: 600, marginBottom: 2 }}>{g.label}</div>
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        {fmtInt(g.n)} khách trong tập đánh giá
      </Typography.Text>
      <div style={{ marginTop: 10, display: 'grid', gridTemplateColumns: '1fr auto', rowGap: 4, fontSize: 13 }}>
        <span>Tỷ lệ mua — nhóm đối chứng</span>
        <strong className="num">{fmtRatioPct(g.control_purchase_rate, 1)}</strong>
        <span>Tỷ lệ mua — nhóm can thiệp</span>
        <strong className="num">{fmtRatioPct(g.treated_purchase_rate, 1)}</strong>
      </div>
      <div style={{ marginTop: 8, paddingTop: 8, borderTop: `1px dashed ${INK.grid}` }}>
        <div style={{ fontSize: 12, color: INK.secondary }}>Chênh lệch tỷ lệ mua</div>
        <div style={{ fontSize: 22, fontWeight: 700, color }} className="num">
          {fmtPp(g.observed_uplift)}
        </div>
        <Typography.Text type="secondary" style={{ fontSize: 12 }}>
          CI 95% [{fmtSigned((g.ci95_lower ?? NaN) * 100, 1)}; {fmtSigned((g.ci95_upper ?? NaN) * 100, 1)}]
        </Typography.Text>
      </div>
    </Card>
  );
}

/** Mục "Uplift chọn ai?" trên trang Đánh giá: chỉ hiển thị, không tự tính lại số liệu. */
export function SegmentProfileSection({ profile }: { profile: SegmentProfile }) {
  const v = profile.uplift_variant;
  const upliftName = methodLabel('uplift', v);
  const top = profile.features.slice(0, TOP_N);
  // Nhãn ngắn cho biểu đồ; feature chưa có nhãn ngắn thì dùng mô tả do Model gửi, cuối cùng mới dùng tên kỹ thuật.
  const label = (f: SegmentFeature) => FEATURE_LABEL[f.name] ?? f.description ?? f.name;
  const data = top.map((f) => ({
    name: f.name,
    label: label(f),
    response: f.std_diff_vs_all.response,
    uplift: f.std_diff_vs_all.uplift,
  }));

  const columns: ColumnsType<SegmentFeature> = [
    {
      title: 'Đặc trưng',
      dataIndex: 'name',
      render: (n: string, f) => (
        <div>
          <span title={n}>{FEATURE_LABEL[n] ?? n}</span>
          {f.description && <div style={{ fontSize: 12, color: INK.secondary }}>{f.description}</div>}
        </div>
      ),
    },
    { title: 'TB tất cả', align: 'right', render: (_, f) => <span className="num">{fmtNum(f.mean.all, 2)}</span> },
    { title: 'TB Response chọn', align: 'right', render: (_, f) => <span className="num">{fmtNum(f.mean.response, 2)}</span> },
    { title: `TB ${upliftName} chọn`, align: 'right', render: (_, f) => <span className="num">{fmtNum(f.mean.uplift, 2)}</span> },
    {
      title: 'Lệch chuẩn hóa (Response / Uplift)',
      align: 'right',
      render: (_, f) => (
        <span className="num">
          {fmtSigned(f.std_diff_vs_all.response, 2)} / {fmtSigned(f.std_diff_vs_all.uplift, 2)}
        </span>
      ),
    },
  ];

  return (
    <>
      <Typography.Paragraph type="secondary" style={{ marginTop: -4 }}>
        Tại K = {fmtNum(profile.k_pct)}%, so sánh nhóm khách mà Response và {upliftName} chọn với toàn bộ khách trong tập
        đánh giá. Tỷ lệ mua tính riêng trên nhóm đối chứng và nhóm được chỉ định can thiệp trong từng tập khách được chọn. Chênh lệch là ước lượng mô tả về tác động (ITT), không xác nhận từng khách đã sử dụng ưu đãi.
      </Typography.Paragraph>
      <Row gutter={[16, 16]} style={{ marginBottom: 16 }}>
        {profile.groups.map((g) => (
          <Col xs={24} md={8} key={g.key}>
            <GroupCard g={g} variant={v} />
          </Col>
        ))}
      </Row>
      <ChartCard
        title={`Đặc điểm khách hàng theo phương pháp (${TOP_N} đặc trưng khác biệt nhất)`}
        chart={
          <ResponsiveContainer width="100%" height={Math.max(260, 46 * data.length + 60)}>
            <BarChart data={data} layout="vertical" margin={{ top: 8, right: 24, bottom: 8, left: 8 }} barGap={2}>
              <CartesianGrid stroke={INK.grid} horizontal={false} />
              <XAxis
                type="number"
                stroke={INK.axis}
                tick={{ fill: INK.secondary, fontSize: 12 }}
                tickFormatter={(x: number) => fmtNum(x, 1)}
                label={{ value: 'Lệch so với trung bình tất cả khách (đơn vị độ lệch chuẩn)', position: 'insideBottom', offset: -4, fill: INK.secondary, fontSize: 12 }}
                height={40}
              />
              <YAxis type="category" dataKey="label" width={260} stroke={INK.axis} tick={{ fill: INK.primary, fontSize: 12 }} />
              <ReferenceLine x={0} stroke={INK.axis} />
              <Tooltip formatter={(x: number) => fmtSigned(x, 2)} />
              <Legend verticalAlign="top" height={30} iconType="circle" />
              <Bar dataKey="response" name="Response chọn" fill={groupColor('response', v)} isAnimationActive={false} />
              <Bar dataKey="uplift" name={`${upliftName} chọn`} fill={groupColor('uplift', v)} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        }
        table={<Table size="small" rowKey="name" columns={columns} dataSource={profile.features} pagination={false} />}
        caption={
          <>
            Thanh sang phải: nhóm đó cao hơn trung bình ở feature này; sang trái: thấp hơn. Ví dụ, nếu Response lệch phải ở
            "số lần mua" còn Uplift lệch trái thì Response đang chọn khách mua nhiều sẵn, Uplift chọn khách ít mua mà ưu đãi
            tác động được. Đây là mô tả nhóm được chọn, không phải quan hệ nhân quả của từng feature.
          </>
        }
      />
    </>
  );
}
