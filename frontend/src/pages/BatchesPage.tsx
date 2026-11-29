import { FEATURE_LABEL } from '../lib/labels';
import {
  CloudUploadOutlined,
  DownloadOutlined,
  InboxOutlined,
  PlayCircleOutlined,
  ReloadOutlined,
} from '@ant-design/icons';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Row,
  Collapse,
  Descriptions,
  Drawer,
  Empty,
  Input,
  Space,
  Skeleton,
  Statistic,
  Table,
  Tag,
  Typography,
  Upload,
} from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/endpoints';
import type { CandidateBatch, InputCustomer } from '../api/types';
import { ApiErrorAlert } from '../components/ApiErrorAlert';
import { PageHead } from '../components/PageHead';
import { useConfig } from '../context/ConfigContext';
import { useAsync } from '../hooks/useAsync';
import { parseCandidatesCsv, templateHeader, type CsvIssue, type CsvParseResult } from '../lib/csv';
import { saveBlob } from '../lib/download';
import { fmtDateTime, fmtInt, fmtNum, fmtRatioPct } from '../lib/format';

import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';

interface ParsedFile {
  fileName: string;
  result: CsvParseResult;
}

const PREVIEW_ROWS = 10;

export function BatchesPage() {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const { config } = useConfig();
  const batches = useAsync(() => api.listBatches(), []);
  const [parsed, setParsed] = useState<ParsedFile | null>(null);
  const [name, setName] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const [detailId, setDetailId] = useState<string | null>(null);

  const features = config?.features ?? [];
  const maxRows = config?.limits.max_customers_per_batch ?? 5000;

  const onFile = async (file: File) => {
    if (!config) {
      message.error('Chưa tải được cấu hình (/config) nên chưa biết danh sách feature để kiểm tra file.');
      return;
    }
    const text = await file.text();
    const result = parseCandidatesCsv(text, config.features, maxRows);
    setParsed({ fileName: file.name, result });
    setName(file.name.replace(/\.csv$/i, ''));
    setSubmitError(null);
  };

  const submit = async () => {
    if (!parsed || !config) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const batch = await api.createBatch({
        name: name.trim() || parsed.fileName,
        ...(config.feature_schema_version ? { expected_feature_schema_version: config.feature_schema_version } : {}),
        customers: parsed.result.customers,
      });
      message.success(`Đã lưu tập "${batch.name}" (${fmtInt(batch.total_customers)} khách).`);
      setParsed(null);
      setName('');
      batches.reload();
    } catch (e) {
      setSubmitError(e);
    } finally {
      setSubmitting(false);
    }
  };

  const downloadTemplate = () => {
    if (!config) return;
    saveBlob(
      new Blob([templateHeader(config.features) + '\n'], { type: 'text/csv;charset=utf-8' }),
      'mau_tap_khach.csv',
    );
  };

  const errorColumns: ColumnsType<CsvIssue & { key: number }> = [
    { title: 'Dòng', dataIndex: 'line', width: 80, render: (v: number | null) => v ?? 'Cả file' },
    { title: 'Cột', dataIndex: 'column', width: 140, render: (v: string | null) => v ?? '—' },
    {
      title: 'Giá trị',
      dataIndex: 'value',
      width: 160,
      render: (v?: string) =>
        v === undefined ? '—' : <span style={{ whiteSpace: 'pre' }}>{v === '' ? '(trống)' : v}</span>,
    },
    { title: 'Lỗi', dataIndex: 'message' },
  ];

  const previewColumns = useMemo<ColumnsType<InputCustomer>>(
    () => [
      {
        title: 'Mã khách hàng',
        dataIndex: 'customer_id',
        fixed: 'left',
        render: (v: string) => <span style={{ whiteSpace: 'pre' }}>{v}</span>,
      },
      {
        title: 'Đủ điều kiện',
        dataIndex: 'eligible',
        render: (v?: boolean) => (v === false ? <Tag color="red">Không</Tag> : 'Có'),
      },
      ...features.map((f) => ({
        title: f.name,
        key: f.name,
        align: 'right' as const,
        render: (_: unknown, row: InputCustomer) => {
          if (!(f.name in row.features)) return <span className="null-cell">(không có cột)</span>;
          const v = row.features[f.name];
          return v === null ? <span className="null-cell">null</span> : <span className="num">{String(v)}</span>;
        },
      })),
    ],
    [features],
  );

  const batchColumns: ColumnsType<CandidateBatch> = [
    {
      title: 'Tên tập',
      dataIndex: 'name',
      render: (v: string, r) => <a onClick={() => setDetailId(r.batch_id)}>{v}</a>,
    },
    { title: 'Số khách', dataIndex: 'total_customers', align: 'right', render: fmtInt },
    { title: 'Đủ điều kiện', dataIndex: 'eligible_customers', align: 'right', render: fmtInt },
    {
      title: 'Tương thích dữ liệu',
      dataIndex: 'feature_schema_version',
      render: (v: string) =>
        config?.feature_schema_version && v !== config.feature_schema_version ? (
          <Tag color="red" title="Khác phiên bản mô hình hiện tại: phân bổ sẽ bị lỗi, cần nhập lại">
            Cần nhập lại
          </Tag>
        ) : (
          <Tag color="green">Tương thích</Tag>
        ),
    },
    { title: 'Không đủ điều kiện', render: (_, r) => fmtInt(r.total_customers - r.eligible_customers), align: 'right' },
    { title: 'Thời gian nhập', dataIndex: 'created_at', render: fmtDateTime },
    {
      title: '',
      key: 'actions',
      align: 'right',
      render: (_, r) => (
        <Button
          size="small"
          icon={<PlayCircleOutlined />}
          onClick={() => navigate(`/allocate?batch=${encodeURIComponent(r.batch_id)}`)}
        >
          Phân bổ
        </Button>
      ),
    },
  ];

  const result = parsed?.result;
  const canSubmit = !!result && result.errors.length === 0 && result.customers.length > 0 && !submitting;

  return (
    <>
      <PageHead title="Tập khách hàng" description="Nhập, kiểm tra và quản lý dữ liệu khách hàng dùng để phân bổ." />

      <div className="section-gap">
        <Card
          title="Nhập tập khách từ CSV"
          extra={
            <Button size="small" icon={<DownloadOutlined />} onClick={downloadTemplate} disabled={!config}>
              Tải file mẫu
            </Button>
          }
        >
          <Space direction="vertical" size={16} style={{ width: '100%' }}>
            <Collapse
              items={[
                {
                  key: 'schema',
                  label: `Hướng dẫn định dạng CSV · ${features.length} đặc trưng`,
                  children: (
                    <>
                      <Typography.Paragraph>
                        Ô trống là dữ liệu thiếu. Điều kiện phân bổ do dữ liệu đầu vào xác định (không do mô hình suy
                        ra): cột eligible nhận true, false, 1, 0; nếu thiếu cột, mọi khách đều đủ điều kiện. Tối đa{' '}
                        {fmtInt(maxRows)} khách.
                      </Typography.Paragraph>
                      <Table
                        size="small"
                        rowKey="name"
                        pagination={false}
                        dataSource={features}
                        columns={[
                          { title: 'Tên cột', dataIndex: 'name' },
                          {
                            title: 'Bắt buộc có cột',
                            dataIndex: 'required',
                            render: (v: boolean) => (v ? 'Có' : 'Không'),
                          },
                          { title: 'Ý nghĩa', dataIndex: 'description' },
                        ]}
                      />
                    </>
                  ),
                },
              ]}
            />
            <Upload.Dragger
              accept=".csv,text/csv"
              multiple={false}
              showUploadList={false}
              disabled={!config}
              beforeUpload={(file) => {
                void onFile(file);
                return false;
              }}
            >
              <p className="ant-upload-drag-icon">
                <InboxOutlined />
              </p>
              <p className="ant-upload-text">Kéo file CSV vào đây hoặc bấm để chọn file</p>
              <p className="ant-upload-hint">Tệp CSV · Tối đa {fmtInt(maxRows)} khách hàng</p>
            </Upload.Dragger>

            {parsed && result && (
              <>
                <Space size={40} wrap>
                  <Statistic
                    groupSeparator="."
                    decimalSeparator=","
                    title="File"
                    value={parsed.fileName}
                    valueStyle={{ fontSize: 16 }}
                  />
                  <Statistic
                    groupSeparator="."
                    decimalSeparator=","
                    title="Số dòng khách"
                    value={fmtInt(result.rowCount)}
                  />
                  <Statistic
                    groupSeparator="."
                    decimalSeparator=","
                    title="Hợp lệ"
                    value={fmtInt(result.customers.length)}
                  />
                  <Statistic
                    groupSeparator="."
                    decimalSeparator=","
                    title="Đủ điều kiện"
                    value={fmtInt(result.eligibleCount)}
                  />
                  <Statistic
                    title="Lỗi"
                    value={fmtInt(result.errors.length)}
                    valueStyle={{ color: result.errors.length ? '#d03b3b' : undefined }}
                  />
                </Space>

                {result.warnings.length > 0 && (
                  <Alert
                    type="warning"
                    showIcon
                    message="Lưu ý"
                    description={
                      <ul style={{ margin: 0, paddingLeft: 18 }}>
                        {result.warnings.map((w) => (
                          <li key={w}>{w}</li>
                        ))}
                      </ul>
                    }
                  />
                )}

                {result.errors.length > 0 ? (
                  <>
                    <Alert
                      type="error"
                      showIcon
                      message={`File có ${fmtInt(result.errors.length)} lỗi, chưa thể gửi lên`}
                      description="Sửa các lỗi dưới đây trong file rồi chọn lại file."
                    />
                    <Table
                      size="small"
                      rowKey="key"
                      columns={errorColumns}
                      dataSource={result.errors.map((e, i) => ({ ...e, key: i }))}
                      pagination={{ pageSize: 10, showSizeChanger: false }}
                    />
                  </>
                ) : (
                  <>
                    <div>
                      <Typography.Text strong>
                        Xem trước {Math.min(PREVIEW_ROWS, result.customers.length)} dòng đầu
                      </Typography.Text>
                      <Table<InputCustomer>
                        size="small"
                        rowKey="customer_id"
                        columns={previewColumns}
                        dataSource={result.customers.slice(0, PREVIEW_ROWS)}
                        pagination={false}
                        scroll={{ x: 'max-content' }}
                        style={{ marginTop: 8 }}
                      />
                    </div>
                    <Space wrap>
                      <span>Tên tập</span>
                      <Input
                        aria-label="Tên tập"
                        value={name}
                        maxLength={200}
                        onChange={(e) => setName(e.target.value)}
                        style={{ width: 360 }}
                      />
                      <Button
                        type="primary"
                        icon={<CloudUploadOutlined />}
                        disabled={!canSubmit}
                        loading={submitting}
                        onClick={submit}
                      >
                        Lưu tập khách
                      </Button>
                      <Button onClick={() => setParsed(null)}>Bỏ file này</Button>
                    </Space>
                  </>
                )}
                {submitError !== null && <ApiErrorAlert error={submitError} />}
              </>
            )}
          </Space>
        </Card>

        <Card
          title="Các tập khách đã nhập"
          extra={
            <Button size="small" icon={<ReloadOutlined />} onClick={batches.reload} loading={batches.loading}>
              Tải lại
            </Button>
          }
        >
          {batches.error !== null && (
            <ApiErrorAlert error={batches.error} onRetry={batches.reload} style={{ marginBottom: 12 }} />
          )}
          <Table<CandidateBatch>
            rowKey="batch_id"
            size="middle"
            loading={batches.loading && !batches.data}
            columns={batchColumns}
            dataSource={batches.data?.items ?? []}
            pagination={{ pageSize: 10 }}
            locale={{ emptyText: <Empty description="Chưa có tập khách nào. Hãy nhập file CSV ở trên." /> }}
          />
        </Card>
      </div>

      <BatchDrawer key={detailId ?? 'closed'} batchId={detailId} onClose={() => setDetailId(null)} />
    </>
  );
}

/** Chi tiết một tập khách (GET /candidate-batches/{id}, không kèm features). */
function BatchDrawer({ batchId, onClose }: { batchId: string | null; onClose: () => void }) {
  const detail = useAsync(() => (batchId ? api.getBatch(batchId) : Promise.resolve(null)), [batchId]);
  const statistics = useAsync(() => (batchId ? api.getBatchStatistics(batchId) : Promise.resolve(null)), [batchId]);
  const { config } = useConfig();
  const stats = statistics.loading || statistics.error ? null : statistics.data;

  return (
    <Drawer title="Chi tiết tập khách" open={batchId !== null} onClose={onClose} width="min(740px, 100vw)">
      {detail.error !== null && <ApiErrorAlert error={detail.error} onRetry={detail.reload} />}
      {detail.data?.batch_id === batchId && detail.data && (
        <Descriptions
          column={1}
          size="small"
          items={[
            {
              key: 'id',
              label: 'Mã tập',
              children: <Typography.Text copyable>{detail.data.batch_id}</Typography.Text>,
            },
            { key: 'name', label: 'Tên', children: detail.data.name },
            { key: 'total', label: 'Tổng số khách', children: fmtInt(detail.data.total_customers) },
            { key: 'eligible', label: 'Đủ điều kiện', children: fmtInt(detail.data.eligible_customers) },
            {
              key: 'excluded',
              label: 'Không đủ điều kiện',
              children: fmtInt(detail.data.total_customers - detail.data.eligible_customers),
            },
            { key: 'created', label: 'Thời gian nhập', children: fmtDateTime(detail.data.created_at) },
          ]}
        />
      )}
      {statistics.loading && <Skeleton active />}
      {statistics.error !== null && <ApiErrorAlert error={statistics.error} onRetry={statistics.reload} />}
      {stats && detail.data?.batch_id === batchId && (
        <div className="section-gap" style={{ marginTop: 24 }}>
          <Card title="Hành vi mua hàng và chất lượng dữ liệu">
            <Row gutter={[12, 12]}>
              {[
                { key: 'recency_days', title: 'Số ngày từ lần mua gần nhất (TB)' },
                { key: 'n_transactions_30d', title: 'Số giao dịch 30 ngày (TB)' },
                { key: 'spend_30d', title: 'Chi tiêu 30 ngày (TB, RUB)' },
              ]
                .filter((q) => stats.features.some((f) => f.name === q.key))
                .map((q) => (
                  <Col xs={24} md={8} key={q.key}>
                    <Statistic title={q.title} value={fmtNum(stats.features.find((f) => f.name === q.key)?.mean, 2)} />
                  </Col>
                ))}
            </Row>
            <p className="hint">
              Trung bình tính trên các giá trị hiện có; giá trị thiếu không được coi là 0. Thống kê mô tả toàn bộ tập,
              không phải đánh giá hiệu quả mô hình.
            </p>
            <Table
              size="small"
              rowKey="name"
              dataSource={stats.features}
              pagination={{ pageSize: 10 }}
              columns={[
                {
                  title: 'Đặc trưng',
                  dataIndex: 'name',
                  render: (name: string) => (
                    <span title={config?.features.find((f) => f.name === name)?.description ?? name}>{FEATURE_LABEL[name] ?? name}</span>
                  ),
                },
                {
                  title: 'Trung bình / tỷ lệ',
                  dataIndex: 'mean',
                  render: (v: number | null, f) =>
                    ['gender_f', 'gender_m', 'has_redeemed'].includes(f.name) ? fmtRatioPct(v) : fmtNum(v, 2),
                },
                { title: 'Có dữ liệu', dataIndex: 'valid_count', render: fmtInt },
                {
                  title: 'Thiếu',
                  render: (_, f) =>
                    `${fmtInt(f.missing_count)} (${fmtRatioPct(stats.total_customers > 0 ? f.missing_count / stats.total_customers : null)})`,
                },
              ]}
            />
          </Card>
          {stats.age_distribution.length > 0 && (
            <Card title="Phân bố tuổi">
              <ResponsiveContainer width="100%" height={220}>
                <BarChart data={stats.age_distribution}>
                  <CartesianGrid vertical={false} strokeDasharray="3 3" />
                  <XAxis dataKey="label" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Bar dataKey="count" name="Khách hàng" fill="#4658ba" />
                </BarChart>
              </ResponsiveContainer>
            </Card>
          )}
        </div>
      )}
    </Drawer>
  );
}
