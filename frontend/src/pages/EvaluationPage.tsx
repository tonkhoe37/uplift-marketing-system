import { CheckCircleFilled, CloseCircleFilled, MinusCircleFilled, ReloadOutlined, WarningFilled } from '@ant-design/icons';
import { Alert, Button, Card, Col, Descriptions, Empty, Result, Row, Segmented, Skeleton, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMemo, useState, type ReactNode } from 'react';
import { api } from '../api/endpoints';
import type {
  AuucEntry,
  ConclusionLevel,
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
import { useAsync } from '../hooks/useAsync';
import { STATUS } from '../lib/colors';
import { DASH, fmtDateTime, fmtInt, fmtNum, fmtPct, fmtRange, fmtRatioPct, fmtSigned } from '../lib/format';
import { CONCLUSION_LABEL, methodLabel, PROPENSITY_TYPE_LABEL } from '../lib/labels';

const LEVEL_COLOR: Record<ConclusionLevel, string> = {
  evidence: 'green',
  insufficient: 'orange',
  no_improvement: 'red',
  none: 'default',
};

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

function SectionTitle({ n, children }: { n: number; children: ReactNode }) {
  return (
    <Typography.Title level={4} style={{ margin: '28px 0 12px' }}>
      {n}. {children}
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
        description="Kết quả đánh giá offline do Model Service tính sẵn trên dữ liệu thử nghiệm ngẫu nhiên. Trang này chỉ hiển thị, không tự tính lại số liệu."
        extra={
          <Space>
            {r?.evaluation_status === 'completed' && (
              <Tag color={LEVEL_COLOR[r.conclusion.level]} style={{ fontSize: 13, padding: '4px 10px' }}>
                Kết luận: {CONCLUSION_LABEL[r.conclusion.level]}
              </Tag>
            )}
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
                (<a href={report.dataset.source_url} target="_blank" rel="noreferrer">nguồn</a>)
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
  const [kFilter, setKFilter] = useState<number | 'all'>('all');
  const d = report.diagnostics ?? null;
  const rows = useMemo(
    () => (kFilter === 'all' ? report.results : report.results.filter((row) => row.target_k_pct === kFilter)),
    [report.results, kFilter],
  );

  const resultColumns: ColumnsType<EvaluationRow & { key: number }> = [
    { title: 'Phương pháp', key: 'm', render: (_, row) => <MethodTag method={row.method} variant={row.variant} /> },
    {
      title: 'K mục tiêu',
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
    { title: 'Δ so với Random [CI95]', dataIndex: 'delta_vs_random', align: 'right', render: (v: DeltaWithCI | null) => <Delta d={v} /> },
    { title: 'Δ so với Response [CI95]', dataIndex: 'delta_vs_response', align: 'right', render: (v: DeltaWithCI | null) => <Delta d={v} /> },
  ];

  const auucColumns: ColumnsType<AuucEntry & { key: number }> = [
    { title: 'Phương pháp', key: 'm', render: (_, row) => <MethodTag method={row.method} variant={row.variant} /> },
    { title: 'AUUC', dataIndex: 'value', align: 'right', render: (v: number) => <strong className="num">{fmtNum(v, 2)}</strong> },
  ];
  const auucDefinitions = Array.from(new Set(report.auuc.map((a) => a.definition)));

  return (
    <div>
      {/* 1. Thẻ chất lượng */}
      <SectionTitle n={1}>Thẻ chất lượng Q1–Q7</SectionTitle>
      {d && d.quality_checks.length > 0 ? (
        <Row gutter={[12, 12]}>
          {d.quality_checks.map((q: QualityCheck) => (
            <Col key={q.id} xs={24} sm={12} lg={8} xxl={6}>
              <Card size="small" style={{ height: '100%', borderColor: q.passed === false ? '#f3c1c1' : undefined }}>
                <Space style={{ width: '100%', justifyContent: 'space-between' }}>
                  <Typography.Text strong style={{ fontSize: 16 }}>
                    {q.id}
                  </Typography.Text>
                  <PassMark passed={q.passed} />
                </Space>
                <div style={{ margin: '6px 0 8px', fontWeight: 500 }}>{q.label}</div>
                <Descriptions
                  size="small"
                  column={1}
                  items={[
                    { key: 'v', label: 'Giá trị', children: q.value === null ? DASH : typeof q.value === 'number' ? fmtNum(q.value, 4) : q.value },
                    { key: 't', label: 'Ngưỡng đạt', children: q.threshold ?? DASH },
                    ...(q.notes ? [{ key: 'n', label: 'Ghi chú', children: q.notes }] : []),
                  ]}
                />
              </Card>
            </Col>
          ))}
        </Row>
      ) : (
        <Empty description="Model chưa gửi thẻ chất lượng (diagnostics.quality_checks)." />
      )}

      {/* 2. Bảng kết quả */}
      <SectionTitle n={2}>Kết quả theo từng mức K</SectionTitle>
      <Card
        title="Incremental@K và chênh lệch Δ"
        extra={
          <Segmented
            size="small"
            value={String(kFilter)}
            onChange={(v) => setKFilter(v === 'all' ? 'all' : Number(v))}
            options={[{ value: 'all', label: 'Tất cả K' }, ...report.k_grid_pct.map((k) => ({ value: String(k), label: `${k}%` }))]}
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
          onRow={(row) => ({ style: row.target_k_pct === report.k_primary_pct ? { fontWeight: 700, background: '#f5f6fd' } : undefined })}
        />
        <div className="chart-caption">
          Dòng in đậm là K chính ({report.k_primary_pct !== null ? fmtPct(report.k_primary_pct) : DASH}). Δ có khoảng tin cậy
          95% không chứa 0 được tô xanh nếu dương, đỏ nếu âm. Đơn vị: số lượt mua tăng thêm nhờ ưu đãi ({report.estimator.name ?? 'ước lượng'}
          ), CI theo {report.ci_method.name ?? DASH} với {fmtInt(report.ci_method.n_bootstrap)} lần lặp.
        </div>
      </Card>

      <div style={{ marginTop: 16 }}>
        <ChartCard
          title="So sánh hiệu quả các phương pháp: Incremental@K (kèm CI95)"
          chart={<IncrementalChart rows={report.results} kGrid={report.k_grid_pct} />}
          table={
            <Table<EvaluationRow & { key: number }>
              size="small"
              rowKey="key"
              pagination={false}
              dataSource={report.results.map((row, i) => ({ ...row, key: i }))}
              columns={[
                { title: 'Phương pháp', key: 'm', render: (_, row) => methodLabel(row.method, row.variant) },
                { title: 'K', dataIndex: 'target_k_pct', render: (v: number) => fmtPct(v) },
                { title: 'Incremental@K', dataIndex: 'incremental_conversions_at_k', align: 'right', render: (v: number) => fmtNum(v, 1) },
                { title: 'CI95', key: 'ci', align: 'right', render: (_, row) => fmtRange(row.ci95_lower, row.ci95_upper, 1) },
              ]}
            />
          }
          caption="Cột cao hơn = nhiều lượt mua tăng thêm hơn khi tặng cùng số suất. Thanh đen là khoảng tin cậy 95%."
        />
      </div>

      {/* 3. Qini + AUUC */}
      <SectionTitle n={3}>Đường Qini và AUUC</SectionTitle>
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={16}>
          <ChartCard
            title="Đường Qini (cộng dồn số lượt mua tăng thêm)"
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
                      {Y_UNIT_LABEL[report.qini_curves[0].y_unit] ? ` (${Y_UNIT_LABEL[report.qini_curves[0].y_unit]})` : ''}.
                    </div>
                  </>
                )}
                <div>Đường càng cong lên phía trên đường Random (nét đứt) thì cách xếp hạng càng tốt.</div>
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

      {/* 4. Calibration */}
      <SectionTitle n={4}>Calibration của điểm uplift</SectionTitle>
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
                      { title: 'Nhận/Không nhận', key: 'n', render: (_, b) => `${fmtInt(b.n_treated)} / ${fmtInt(b.n_control)}` },
                      { title: 'Dự đoán', dataIndex: 'predicted_uplift_mean', align: 'right', render: (v: number) => fmtRatioPct(v, 2) },
                      { title: 'Thực tế', dataIndex: 'observed_uplift', align: 'right', render: (v: number) => fmtRatioPct(v, 2) },
                      { title: 'CI95 thực tế', key: 'ci', align: 'right', render: (_, b) => `${fmtRatioPct(b.ci95_lower, 2)} – ${fmtRatioPct(b.ci95_upper, 2)}` },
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
      <SectionTitle n={5}>Thông tin dữ liệu và cách đánh giá</SectionTitle>
      <DataInfo report={report} />

      {/* 6. Kết luận */}
      <SectionTitle n={6}>Kết luận</SectionTitle>
      <Card>
        <Space direction="vertical" size={12} style={{ width: '100%' }}>
          <Space wrap>
            <Tag color={LEVEL_COLOR[report.conclusion.level]} style={{ fontSize: 15, padding: '6px 12px' }}>
              {CONCLUSION_LABEL[report.conclusion.level]}
            </Tag>
            <Typography.Text type="secondary">mức kết luận: {report.conclusion.level}</Typography.Text>
          </Space>
          <Typography.Paragraph style={{ fontSize: 15, margin: 0 }}>{report.conclusion.text}</Typography.Paragraph>
          {report.conclusion.limitations.length > 0 && (
            <Alert
              type="warning"
              showIcon
              message="Giới hạn"
              description={
                <ul style={{ margin: 0, paddingLeft: 18 }}>
                  {report.conclusion.limitations.map((l) => (
                    <li key={l}>{l}</li>
                  ))}
                </ul>
              }
            />
          )}
        </Space>
      </Card>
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
    { title: 'Số lần Δ > 0 so với Random', dataIndex: 'positive_delta_vs_random_runs', align: 'right', render: (v: number | null) => v ?? DASH },
    { title: 'Số lần Δ > 0 so với Response', dataIndex: 'positive_delta_vs_response_runs', align: 'right', render: (v: number | null) => v ?? DASH },
  ];
  const runtimeColumns: ColumnsType<RuntimeEntry & { key: number }> = [
    { title: 'Phương pháp', key: 'm', render: (_, s) => <MethodTag method={s.method} variant={s.variant} /> },
    { title: 'Thời gian train (giây)', dataIndex: 'train_seconds', align: 'right', render: (v?: number | null) => fmtNum(v ?? null, 2) },
    { title: 'Chấm điểm (ms / 1.000 dòng)', dataIndex: 'score_ms_per_1k_rows', align: 'right', render: (v?: number | null) => fmtNum(v ?? null, 2) },
    { title: 'RAM tối đa (MB)', dataIndex: 'peak_ram_mb', align: 'right', render: (v?: number | null) => fmtNum(v ?? null, 0) },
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
                label: 'Treatment',
                children: report.treatment ? (
                  <Space direction="vertical" size={0}>
                    <span>
                      {report.treatment.label}{' '}
                      {report.treatment.verified ? <Tag color="green">Đã xác minh</Tag> : <Tag color="orange">Chưa xác minh</Tag>}
                    </span>
                    <span className="hint">
                      treatment = {report.treatment.treatment_code}, control = {report.treatment.control_code}
                    </span>
                  </Space>
                ) : (
                  DASH
                ),
              },
              { key: 'oc', label: 'Outcome', children: report.outcome ?? DASH },
              { key: 'split', label: 'Tập dùng để đánh giá', children: report.evaluation_split ?? DASH },
              { key: 'n', label: 'Số dòng đánh giá / tập test', children: `${fmtInt(report.n_evaluated)} / ${fmtInt(report.n_test)}` },
              { key: 'frozen', label: 'Đóng băng model trước test', children: yesNo(report.model_frozen_before_test) },
              { key: 'tested', label: 'Đã đánh giá trên test', children: yesNo(report.test_evaluated) },
              { key: 'est', label: 'Cách ước lượng', children: `${report.estimator.name ?? DASH}${report.estimator.description ? `: ${report.estimator.description}` : ''}` },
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
                      {report.propensity.verified ? <Tag color="green">Đã xác minh</Tag> : <Tag color="orange">Chưa xác minh</Tag>}
                    </span>
                    {(report.propensity.source || report.propensity.notes) && (
                      <span className="hint">{[report.propensity.source, report.propensity.notes].filter(Boolean).join('. ')}</span>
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
                  children: d.randomization_check.passed ? <Tag color="green">Đạt</Tag> : <Tag color="red">Không đạt</Tag>,
                },
                { key: 'nt', label: 'Số khách nhận / không nhận', children: `${fmtInt(d.randomization_check.n_treated)} / ${fmtInt(d.randomization_check.n_control)}` },
                { key: 'rate', label: 'Tỷ lệ nhận ưu đãi', children: fmtRatioPct(d.randomization_check.treatment_rate, 2) },
                { key: 'smd', label: 'max |SMD|', children: fmtNum(d.randomization_check.max_abs_smd, 4) },
                { key: 'smd1', label: 'Số feature có |SMD| > 0,1', children: fmtInt(d.randomization_check.n_features_smd_gt_0_1) },
                {
                  key: 'ate',
                  label: 'ATE (tỷ lệ mua T − C)',
                  children: `${fmtRatioPct(d.ate.value, 2)} [CI95: ${fmtRatioPct(d.ate.ci95_lower, 2)} – ${fmtRatioPct(d.ate.ci95_upper, 2)}]`,
                },
                { key: 'auc', label: 'AUC của Response model', children: fmtNum(d.response_model_auc, 3) },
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
