import {
  CheckCircleFilled,
  CloseCircleFilled,
  MinusCircleFilled,
  ReloadOutlined,
  WarningFilled,
} from '@ant-design/icons';
import {
  Button,
  Card,
  Col,
  Descriptions,
  Empty,
  Result,
  Row,
  Segmented,
  Skeleton,
  Space,
  Table,
  Tabs,
  Tag,
  Typography,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMemo, useState, type ReactNode } from 'react';
import { api } from '../api/endpoints';
import type {
  AuucEntry,
  DeltaWithCI,
  EvaluationReport,
  EvaluationRow,
  QualityCheck,
  RuntimeEntry,
  StabilityEntry,
} from '../api/types';
import { ApiErrorAlert } from '../components/ApiErrorAlert';
import { ChartCard } from '../components/ChartCard';
import { CalibrationChart, IncrementalChart, QiniChart, Y_UNIT_LABEL } from '../components/charts/EvaluationCharts';
import { MethodTag } from '../components/MethodTag';
import { PageHead } from '../components/PageHead';
import { SegmentProfileSection } from '../components/SegmentProfile';
import { SupplementaryCard } from '../components/SupplementaryAnalysis';
import { useAsync } from '../hooks/useAsync';
import { STATUS } from '../lib/colors';
import { DASH, fmtDateTime, fmtInt, fmtNum, fmtPct, fmtRange, fmtRatioPct, fmtSigned } from '../lib/format';
import { CONCLUSION_LABEL, methodLabel, PROPENSITY_TYPE_LABEL } from '../lib/labels';

import { deltaEvidence, qualityStatus } from '../lib/evaluationDisplay';

function MockRibbon() {
  return (
    <div className="mock-strip" style={{ borderRadius: 8, border: '1px solid #f5c26b', marginBottom: 16 }}>
      <WarningFilled />
      MOCK — KHÔNG PHẢI KẾT QUẢ THẬT
      <small>Báo cáo đánh giá này là dữ liệu giả lập (mock = true), không được dùng trong báo cáo.</small>
    </div>
  );
}

function PassMark({ passed }: { passed: boolean | null }) {
  if (passed === true)
    return (
      <span style={{ color: STATUS.good, fontWeight: 600 }}>
        <CheckCircleFilled /> ✔ Đạt
      </span>
    );
  if (passed === false)
    return (
      <span style={{ color: STATUS.critical, fontWeight: 600 }}>
        <CloseCircleFilled /> ✘ Không đạt
      </span>
    );
  return (
    <span style={{ color: STATUS.neutral, fontWeight: 600 }}>
      <MinusCircleFilled /> — Chưa đánh giá
    </span>
  );
}

/** Δ kèm CI: CI không chứa 0 thì tô xanh nếu dương, đỏ nếu âm (mục D1.6). */
function Delta({ d }: { d: DeltaWithCI | null }) {
  if (!d) return <span className="null-cell">{DASH}</span>;
  const significant = d.ci95_lower > 0 || d.ci95_upper < 0;
  const color = significant ? (d.value > 0 ? '#0a7d2c' : '#c02a2a') : undefined;
  return (
    <span style={{ color, fontWeight: significant ? 600 : 400 }}>
      {fmtSigned(d.value, 1)}
      <span className="hint" style={{ color: color ?? undefined, marginLeft: 6, fontWeight: 400 }}>
        [{fmtRange(d.ci95_lower, d.ci95_upper, 1)}]
      </span>
    </span>
  );
}

// Trang đã chia tab nên không đánh số mục (n giữ lại để không phải sửa chỗ gọi).
function SectionTitle({ children }: { n?: number; children: ReactNode }) {
  return (
    <Typography.Title level={4} style={{ margin: '28px 0 12px' }}>
      {children}
    </Typography.Title>
  );
}

export function EvaluationPage() {
  const report = useAsync(() => api.getEvaluation(), []);
  const r = report.data;

  return (
    <>
      <PageHead
        title="Đánh giá mô hình"
        description="Kết quả đánh giá offline theo báo cáo nghiên cứu, không phải kết quả của tập khách hàng mới nhập."
        extra={
          <Space>
            <Button icon={<ReloadOutlined />} onClick={report.reload} loading={report.loading}>
              Tải lại
            </Button>
          </Space>
        }
      />

      {report.error !== null && <ApiErrorAlert error={report.error} onRetry={report.reload} />}
      {report.loading && !r && (
        <Card>
          <Skeleton active paragraph={{ rows: 8 }} />
        </Card>
      )}

      {r && r.mock && <MockRibbon />}
      {r && r.evaluation_status === 'pending' && <PendingView report={r} />}
      {r && r.evaluation_status === 'failed' && <FailedView report={r} />}
      {r && r.evaluation_status === 'completed' && <CompletedView report={r} />}
    </>
  );
}

function PendingView({ report }: { report: EvaluationReport }) {
  return (
    <Card>
      <Result
        status="info"
        title="Chưa có kết quả đánh giá"
        subTitle={
          <>
            {report.conclusion.text}
            <br />
            Dữ liệu: {report.dataset.name}
            {report.dataset.source_url && (
              <>
                {' '}
                (
                <a href={report.dataset.source_url} target="_blank" rel="noreferrer">
                  nguồn
                </a>
                )
              </>
            )}
          </>
        }
      />
    </Card>
  );
}

function FailedView({ report }: { report: EvaluationReport }) {
  return (
    <Card>
      <Result
        status="error"
        title="Không thể đánh giá mô hình"
        subTitle={report.error_message ?? report.conclusion.text}
      />
    </Card>
  );
}

function CompletedView({ report }: { report: EvaluationReport }) {
  const [kFilter, setKFilter] = useState<number | 'all'>(report.k_primary_pct ?? 'all');
  const d = report.diagnostics ?? null;
  const rows = useMemo(
    () => (kFilter === 'all' ? report.results : report.results.filter((row) => row.target_k_pct === kFilter)),
    [report.results, kFilter],
  );

  const resultColumns: ColumnsType<EvaluationRow & { key: number }> = [
    { title: 'Phương pháp', key: 'm', render: (_, row) => <MethodTag method={row.method} variant={row.variant} /> },
    {
      title: 'Hạn mức mục tiêu',
      dataIndex: 'target_k_pct',
      align: 'right',
      render: (v: number, row) => <span title={`Tỷ lệ thực tế: ${fmtPct(row.k_pct, 3)}`}>{fmtPct(v)}</span>,
      sorter: (a, b) => a.target_k_pct - b.target_k_pct,
    },
    { title: 'k', dataIndex: 'k', align: 'right', render: fmtInt },
    { title: 'Đã chọn', dataIndex: 'selected_count', align: 'right', render: fmtInt },
    {
      title: 'Incremental@K [CI95]',
      key: 'inc',
      align: 'right',
      sorter: (a, b) => a.incremental_conversions_at_k - b.incremental_conversions_at_k,
      render: (_, row) => (
        <span>
          <strong className="num">{fmtNum(row.incremental_conversions_at_k, 1)}</strong>
          <span className="hint" style={{ marginLeft: 6 }}>
            [{fmtRange(row.ci95_lower, row.ci95_upper, 1)}]
          </span>
        </span>
      ),
    },
    {
      title: 'Δ so với Random [CI95]',
      dataIndex: 'delta_vs_random',
      align: 'right',
      render: (v: DeltaWithCI | null) => <Delta d={v} />,
    },
    {
      title: 'Δ so với Response [CI95]',
      dataIndex: 'delta_vs_response',
      align: 'right',
      render: (v: DeltaWithCI | null) => <Delta d={v} />,
    },
  ];

  const auucColumns: ColumnsType<AuucEntry & { key: number }> = [
    { title: 'Phương pháp', key: 'm', render: (_, row) => <MethodTag method={row.method} variant={row.variant} /> },
    {
      title: 'AUUC',
      dataIndex: 'value',
      align: 'right',
      render: (v: number) => <strong className="num">{fmtNum(v, 2)}</strong>,
    },
  ];
  const auucDefinitions = Array.from(new Set(report.auuc.map((a) => a.definition)));

  return (
    <div>
      <Tabs
        items={[
          {
            key: 'summary',
            label: 'Tổng quan',
            children: (
              <div className="section-gap">
                {' '}
                <Card size="small" title="Thiết lập đánh giá">
                  <Space wrap size={[16, 8]}>
                    <Tag>{report.dataset.name}</Tag>
                    <span>Tập: {report.evaluation_split === 'test' ? 'Kiểm thử' : report.evaluation_split === 'validation' ? 'Validation' : DASH}</span>
                    <span>Khách hàng: <strong>{fmtInt(report.n_evaluated)}</strong></span>
                    <span>Hạn mức chính: <strong>{fmtPct(report.k_primary_pct)}</strong></span>
                  </Space>
                </Card>
                <Card title="Hiệu quả tại hạn mức chính">
                  {report.results.filter((x) => x.method === 'uplift' && x.target_k_pct === report.k_primary_pct).map((x) => (
                    <Card size="small" key={x.variant} style={{ marginBottom: 12 }}>
                      <Typography.Text strong>{methodLabel(x.method, x.variant)}</Typography.Text>
                      <Row gutter={[16, 8]}>
                        <Col xs={24} md={12}>Chênh lệch so với Random: <Delta d={x.delta_vs_random} /><div className="hint">{deltaEvidence(x.delta_vs_random)}</div></Col>
                        <Col xs={24} md={12}>Chênh lệch so với Response: <Delta d={x.delta_vs_response} /><div className="hint">{deltaEvidence(x.delta_vs_response)}</div></Col>
                      </Row>
                    </Card>
                  ))}
                  <IncrementalChart
                    rows={report.results.filter((x) => x.target_k_pct === report.k_primary_pct)}
                    kGrid={report.k_primary_pct === null ? [] : [report.k_primary_pct]}
                  />
                  <div className="hint">
                    Số khách mua hàng tăng thêm ước tính trên tập đánh giá; thanh sai số là CI 95%. Kết luận theo protocol và giới hạn nghiên cứu được trình bày tại tab Đánh giá kỹ thuật.
                  </div>
                </Card>
              </div>
            ),
          },
          {
            key: 'performance',
            label: 'Hiệu quả phân bổ',
            children: (
              <div className="section-gap">
                {' '}
                {/* 2. Bảng kết quả */}
                <SectionTitle n={2}>Kết quả theo từng mức K</SectionTitle>
                <Card
                  title="Khách mua tăng thêm ước tính (Incremental@K)"
                  extra={
                    <Segmented
                      size="small"
                      value={String(kFilter)}
                      onChange={(v) => setKFilter(v === 'all' ? 'all' : Number(v))}
                      options={[
                        { value: 'all', label: 'Tất cả K' },
                        ...report.k_grid_pct.map((k) => ({ value: String(k), label: `${k}%` })),
                      ]}
                    />
                  }
                >
                  <Table<EvaluationRow & { key: number }>
                    size="small"
                    rowKey="key"
                    columns={resultColumns}
                    dataSource={rows.map((row, i) => ({ ...row, key: i }))}
                    pagination={false}
                    scroll={{ x: 980 }}
                    onRow={(row) => ({
                      style:
                        row.target_k_pct === report.k_primary_pct
                          ? { fontWeight: 700, background: '#f5f6fd' }
                          : undefined,
                    })}
                  />
                  <div className="chart-caption">
                    Dòng in đậm là K chính ({report.k_primary_pct !== null ? fmtPct(report.k_primary_pct) : DASH}). Δ có
                    khoảng tin cậy 95% không chứa 0 được tô xanh nếu dương, đỏ nếu âm. Đơn vị: số khách mua hàng tăng
                    thêm ước tính nhờ ưu đãi ({report.estimator.name ?? 'ước lượng'}
                    ), CI theo {report.ci_method.name ?? DASH} với {fmtInt(report.ci_method.n_bootstrap)} lần lặp.
                  </div>
                </Card>
                <div style={{ marginTop: 16 }}>
                  <ChartCard
                    title="So sánh hiệu quả các phương pháp: Incremental@K (kèm CI95)"
                    chart={<IncrementalChart rows={rows} kGrid={kFilter === 'all' ? report.k_grid_pct : [kFilter]} />}
                    caption="Cột cao hơn = ước lượng nhiều khách mua tăng thêm hơn tại cùng hạn mức mục tiêu; số suất thực tế có thể khác. Thanh đen là khoảng tin cậy 95%."
                  />
                </div>
                {/* Qini + AUUC */}
                {report.supplementary_analysis && (
                  <div style={{ marginTop: 16 }}>
                    <SupplementaryCard s={report.supplementary_analysis} kPrimary={report.k_primary_pct} />
                  </div>
                )}
                <SectionTitle n={report.segment_profile ? 4 : 3}>Đường Qini và AUUC</SectionTitle>
                <Row gutter={[16, 16]}>
                  <Col xs={24} xl={16}>
                    <ChartCard
                      title="Đường Qini (cộng dồn số khách mua hàng tăng thêm ước tính)"
                      chart={<QiniChart curves={report.qini_curves} kPrimary={report.k_primary_pct} />}
                      table={
                        <Table
                          size="small"
                          pagination={false}
                          rowKey="x"
                          dataSource={(report.qini_curves[0]?.x_pct ?? []).map((x, i) => {
                            const row: Record<string, string | number> = { x };
                            report.qini_curves.forEach((c) => {
                              row[`${c.method}_${c.variant}`] = c.y[i];
                            });
                            return row;
                          })}
                          columns={[
                            { title: '% khách', dataIndex: 'x', render: (v: number) => `${v}%` },
                            ...report.qini_curves.map((c) => ({
                              title: methodLabel(c.method, c.variant),
                              dataIndex: `${c.method}_${c.variant}`,
                              align: 'right' as const,
                              render: (v: number) => fmtNum(v, 1),
                            })),
                          ]}
                        />
                      }
                      caption={
                        <>
                          {report.qini_curves[0] && (
                            <>
                              <div>Định nghĩa: {report.qini_curves[0].definition}</div>
                              <div>
                                Đơn vị trục dọc (y_unit): {report.qini_curves[0].y_unit}
                                {Y_UNIT_LABEL[report.qini_curves[0].y_unit]
                                  ? ` (${Y_UNIT_LABEL[report.qini_curves[0].y_unit]})`
                                  : ''}
                                .
                              </div>
                            </>
                          )}
                          <div>Qini xếp hạng toàn bộ khách hàng, kể cả uplift không dương; khác với chính sách Incremental@K chỉ chọn uplift dương. Đường cao hơn Random gợi ý khả năng xếp hạng tốt hơn.</div>
                        </>
                      }
                    />
                  </Col>
                  <Col xs={24} xl={8}>
                    <Card title="AUUC (diện tích dưới đường Qini)" style={{ height: '100%' }}>
                      <Table<AuucEntry & { key: number }>
                        size="small"
                        rowKey="key"
                        pagination={false}
                        columns={auucColumns}
                        dataSource={report.auuc.map((a, i) => ({ ...a, key: i }))}
                      />
                      {auucDefinitions.map((def) => (
                        <div key={def} className="chart-caption">
                          Định nghĩa: {def}
                        </div>
                      ))}
                    </Card>
                  </Col>
                </Row>
              </div>
            ),
          },
          {
            key: 'profile',
            label: 'Đặc điểm khách hàng',
            children: (
              <div>
                {' '}
                {/* 3. Chân dung khách được chọn (tùy chọn, chỉ hiện khi Model gửi segment_profile) */}
                {report.segment_profile && (
                  <>
                    <SectionTitle n={3}>Đặc điểm khách hàng được lựa chọn</SectionTitle>
                    <SegmentProfileSection profile={report.segment_profile} />
                  </>
                )}
                {!report.segment_profile && <Empty description="Chưa có phân tích nhóm khách hàng." />}
              </div>
            ),
          },
          {
            key: 'technical',
            label: 'Đánh giá kỹ thuật',
            children: (
              <div className="section-gap">
                <Card title="Tiêu chí đánh giá Q1–Q7">
                  <Table<QualityCheck>
                    rowKey="id"
                    pagination={false}
                    dataSource={d?.quality_checks ?? []}
                    columns={[
                      { title: 'Tiêu chí', render: (_, q) => `${q.id} — ${q.label}` },
                      {
                        title: 'Kết quả',
                        render: (_, q) => (typeof q.value === 'number' ? fmtNum(q.value, 4) : (q.value ?? DASH)),
                      },
                      { title: 'Đánh giá', render: (_, q) => <PassMark passed={q.passed} /> },
                    ]}
                    expandable={{
                      expandedRowRender: (q) => (
                        <>
                          <div>Ngưỡng: {q.threshold ?? DASH}</div>
                          <div>{q.notes}</div>
                        </>
                      ),
                    }}
                  />
                </Card>{' '}
                <Card title="Kết luận theo protocol">
                  <Typography.Paragraph>
                    {CONCLUSION_LABEL[report.conclusion.level]}.
                  </Typography.Paragraph>
                  <Space wrap size={[16, 8]}>
                    <span>Q6 — So sánh với Response: <strong>{qualityStatus(d?.quality_checks, 'Q6')}</strong></span>
                    <span>Q7 — Độ ổn định: <strong>{qualityStatus(d?.quality_checks, 'Q7')}</strong></span>
                  </Space>
                  <details style={{ marginTop: 12 }}>
                    <summary style={{ cursor: 'pointer' }}>Nội dung kết luận từ báo cáo gốc</summary>
                    <Typography.Paragraph style={{ marginTop: 8 }}>{report.conclusion.text}</Typography.Paragraph>
                    <div className="hint">Trạng thái từng tiêu chí cụ thể được ghi trong bảng Q1–Q7 ở trên.</div>
                  </details>
                  {report.conclusion.limitations.length > 0 && (
                    <div style={{ marginTop: 12 }}>
                      <Typography.Text strong>Phạm vi và giới hạn diễn giải</Typography.Text>
                      <ul style={{ margin: '8px 0 0', paddingLeft: 20 }}>
                        {report.conclusion.limitations.map((l, i) => <li key={i}>{l}</li>)}
                      </ul>
                    </div>
                  )}
                </Card>
                {/* 4. Calibration */}
                <SectionTitle n={report.segment_profile ? 5 : 4}>Calibration của điểm uplift</SectionTitle>
                {d && d.uplift_calibration.length > 0 ? (
                  <Row gutter={[16, 16]}>
                    {d.uplift_calibration.map((c) => (
                      <Col key={c.variant} xs={24} xl={12}>
                        <ChartCard
                          title={`${methodLabel('uplift', c.variant)}: dự đoán và thực tế theo ${c.n_bins} nhóm`}
                          chart={<CalibrationChart calibration={c} />}
                          table={
                            <Table
                              size="small"
                              pagination={false}
                              rowKey="bin"
                              dataSource={c.bins}
                              columns={[
                                { title: 'Nhóm', dataIndex: 'bin' },
                                {
                                  title: 'Nhận/Không nhận',
                                  key: 'n',
                                  render: (_, b) => `${fmtInt(b.n_treated)} / ${fmtInt(b.n_control)}`,
                                },
                                {
                                  title: 'Dự đoán',
                                  dataIndex: 'predicted_uplift_mean',
                                  align: 'right',
                                  render: (v: number) => fmtRatioPct(v, 2),
                                },
                                {
                                  title: 'Thực tế',
                                  dataIndex: 'observed_uplift',
                                  align: 'right',
                                  render: (v: number) => fmtRatioPct(v, 2),
                                },
                                {
                                  title: 'CI95 thực tế',
                                  key: 'ci',
                                  align: 'right',
                                  render: (_, b) => `${fmtRatioPct(b.ci95_lower, 2)} – ${fmtRatioPct(b.ci95_upper, 2)}`,
                                },
                              ]}
                            />
                          }
                          caption="Nhóm 1 là nhóm có điểm dự đoán cao nhất. Nếu điểm uplift đúng hướng, cột thực tế giảm dần từ nhóm 1 đến nhóm 10."
                        />
                      </Col>
                    ))}
                  </Row>
                ) : (
                  <Empty description="Model chưa gửi dữ liệu calibration (diagnostics.uplift_calibration)." />
                )}
                {/* 5. Thông tin dữ liệu */}
                <SectionTitle n={report.segment_profile ? 6 : 5}>Thông tin dữ liệu và cách đánh giá</SectionTitle>
                <DataInfo report={report} />
              </div>
            ),
          },
        ]}
      />
    </div>
  );
}

function DataInfo({ report }: { report: EvaluationReport }) {
  const d = report.diagnostics ?? null;
  const yesNo = (v: boolean) => (v ? <Tag color="green">Có</Tag> : <Tag color="orange">Không</Tag>);

  const stabilityColumns: ColumnsType<StabilityEntry & { key: number }> = [
    { title: 'Phương pháp', key: 'm', render: (_, s) => <MethodTag method={s.method} variant={s.variant} /> },
    { title: 'K', dataIndex: 'k_pct', render: (v: number) => fmtPct(v) },
    { title: 'Số lần chạy', dataIndex: 'n_runs', align: 'right' },
    {
      title: 'Số lần Δ > 0 so với Random',
      dataIndex: 'positive_delta_vs_random_runs',
      align: 'right',
      render: (v: number | null) => v ?? DASH,
    },
    {
      title: 'Số lần Δ > 0 so với Response',
      dataIndex: 'positive_delta_vs_response_runs',
      align: 'right',
      render: (v: number | null) => v ?? DASH,
    },
  ];
  const runtimeColumns: ColumnsType<RuntimeEntry & { key: number }> = [
    { title: 'Phương pháp', key: 'm', render: (_, s) => <MethodTag method={s.method} variant={s.variant} /> },
    {
      title: 'Thời gian train (giây)',
      dataIndex: 'train_seconds',
      align: 'right',
      render: (v?: number | null) => fmtNum(v ?? null, 2),
    },
    {
      title: 'Chấm điểm (ms / 1.000 dòng)',
      dataIndex: 'score_ms_per_1k_rows',
      align: 'right',
      render: (v?: number | null) => fmtNum(v ?? null, 2),
    },
    {
      title: 'RAM tối đa (MB)',
      dataIndex: 'peak_ram_mb',
      align: 'right',
      render: (v?: number | null) => fmtNum(v ?? null, 0),
    },
    { title: 'Môi trường', dataIndex: 'environment', render: (v?: string | null) => v ?? DASH },
  ];

  return (
    <Row gutter={[16, 16]}>
      <Col xs={24} xl={12}>
        <Card title="Dữ liệu và thiết lập" style={{ height: '100%' }}>
          <Descriptions
            size="small"
            column={1}
            styles={{ label: { width: 210 } }}
            items={[
              {
                key: 'ds',
                label: 'Dataset',
                children: (
                  <Space size={6} wrap>
                    {report.dataset.name}
                    {report.dataset.version && <Tag>{report.dataset.version}</Tag>}
                    {report.dataset.source_url && (
                      <a href={report.dataset.source_url} target="_blank" rel="noreferrer">
                        nguồn
                      </a>
                    )}
                  </Space>
                ),
              },
              {
                key: 'tr',
                label: 'Can thiệp',
                children: report.treatment ? (
                  <Space direction="vertical" size={0}>
                    <span>
                      {report.treatment.label}{' '}
                      {report.treatment.verified ? (
                        <Tag color="green">Đã xác minh</Tag>
                      ) : (
                        <Tag color="orange">Chưa xác minh</Tag>
                      )}
                    </span>
                    <span className="hint">
                      treatment = {report.treatment.treatment_code}, control = {report.treatment.control_code}
                    </span>
                  </Space>
                ) : (
                  DASH
                ),
              },
              { key: 'oc', label: 'Biến kết quả', children: report.outcome ?? DASH },
              { key: 'split', label: 'Tập dùng để đánh giá', children: report.evaluation_split ?? DASH },
              {
                key: 'n',
                label: 'Số dòng đánh giá / tập test',
                children: `${fmtInt(report.n_evaluated)} / ${fmtInt(report.n_test)}`,
              },
              { key: 'frozen', label: 'Đóng băng model trước test', children: yesNo(report.model_frozen_before_test) },
              { key: 'tested', label: 'Đã đánh giá trên test', children: yesNo(report.test_evaluated) },
              {
                key: 'est',
                label: 'Cách ước lượng',
                children: `${report.estimator.name ?? DASH}${report.estimator.description ? `: ${report.estimator.description}` : ''}`,
              },
              {
                key: 'ci',
                label: 'Khoảng tin cậy',
                children: `${report.ci_method.name ?? DASH}, ${fmtInt(report.ci_method.n_bootstrap)} lần, đơn vị lấy mẫu: ${report.ci_method.unit ?? DASH}`,
              },
              {
                key: 'prop',
                label: 'Propensity (tỷ lệ nhận ưu đãi)',
                children: (
                  <Space direction="vertical" size={0}>
                    <span>
                      {PROPENSITY_TYPE_LABEL[report.propensity.type]}
                      {report.propensity.value !== null ? `: ${fmtNum(report.propensity.value, 4)}` : ''}{' '}
                      {report.propensity.verified ? (
                        <Tag color="green">Đã xác minh</Tag>
                      ) : (
                        <Tag color="orange">Chưa xác minh</Tag>
                      )}
                    </span>
                    {(report.propensity.source || report.propensity.notes) && (
                      <span className="hint">
                        {[report.propensity.source, report.propensity.notes].filter(Boolean).join('. ')}
                      </span>
                    )}
                  </Space>
                ),
              },
              { key: 'gen', label: 'Thời điểm tính', children: fmtDateTime(report.generated_at) },
              { key: 'mv', label: 'Phiên bản model', children: report.model_version ?? DASH },
            ]}
          />
        </Card>
      </Col>
      <Col xs={24} xl={12}>
        <Card title="Kiểm tra dữ liệu thử nghiệm" style={{ height: '100%' }}>
          {d ? (
            <Descriptions
              size="small"
              column={1}
              styles={{ label: { width: 230 } }}
              items={[
                {
                  key: 'rand',
                  label: 'Ngẫu nhiên hóa (T và C cân bằng)',
                  children: d.randomization_check.passed ? (
                    <Tag color="green">Đạt</Tag>
                  ) : (
                    <Tag color="red">Không đạt</Tag>
                  ),
                },
                {
                  key: 'nt',
                  label: 'Số khách nhận / không nhận',
                  children: `${fmtInt(d.randomization_check.n_treated)} / ${fmtInt(d.randomization_check.n_control)}`,
                },
                {
                  key: 'rate',
                  label: 'Tỷ lệ được chỉ định can thiệp',
                  children: fmtRatioPct(d.randomization_check.treatment_rate, 2),
                },
                { key: 'smd', label: 'max |SMD|', children: fmtNum(d.randomization_check.max_abs_smd, 4) },
                {
                  key: 'smd1',
                  label: 'Số feature có |SMD| > 0,1',
                  children: fmtInt(d.randomization_check.n_features_smd_gt_0_1),
                },
                {
                  key: 'ate',
                  label: 'ATE (tỷ lệ mua T − C)',
                  children: `${fmtRatioPct(d.ate.value, 2)} [CI95: ${fmtRatioPct(d.ate.ci95_lower, 2)} – ${fmtRatioPct(d.ate.ci95_upper, 2)}]`,
                },
                { key: 'auc', label: 'AUC của Response (nhóm được chỉ định can thiệp)', children: fmtNum(d.response_model_auc, 3) },
              ]}
            />
          ) : (
            <Empty description="Model chưa gửi diagnostics." />
          )}
        </Card>
      </Col>
      {report.stability && report.stability.length > 0 && (
        <Col xs={24} xl={12}>
          <Card title="Độ ổn định qua các lần chia lại dữ liệu">
            <Table<StabilityEntry & { key: number }>
              size="small"
              rowKey="key"
              pagination={false}
              columns={stabilityColumns}
              dataSource={report.stability.map((s, i) => ({ ...s, key: i }))}
            />
          </Card>
        </Col>
      )}
      {report.runtime && report.runtime.length > 0 && (
        <Col xs={24} xl={12}>
          <Card title="Thời gian train và chấm điểm">
            <Table<RuntimeEntry & { key: number }>
              size="small"
              rowKey="key"
              pagination={false}
              columns={runtimeColumns}
              dataSource={report.runtime.map((s, i) => ({ ...s, key: i }))}
              scroll={{ x: 600 }}
            />
          </Card>
        </Col>
      )}
    </Row>
  );
}
