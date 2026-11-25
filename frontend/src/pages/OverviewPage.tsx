import { CheckCircleFilled, CloseCircleFilled, ReloadOutlined } from '@ant-design/icons';
import { Button, Card, Col, Collapse, Descriptions, Row, Skeleton, Space, Steps, Table, Tag, Typography } from 'antd';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/endpoints';
import type { FeatureSpec, MethodSpec } from '../api/types';
import { ApiErrorAlert } from '../components/ApiErrorAlert';
import { MethodTag } from '../components/MethodTag';
import { PageHead } from '../components/PageHead';
import { useConfig } from '../context/ConfigContext';
import { API_BASE_URL } from '../env';
import { useAsync } from '../hooks/useAsync';
import { STATUS } from '../lib/colors';
import { fmtBudget, fmtInt } from '../lib/format';
import { DATABASE_LABEL, METHOD_HINT, SCORE_TYPE_LABEL, VARIANT_LABEL } from '../lib/labels';

function YesNo({ ok, yes, no }: { ok: boolean; yes: string; no: string }) {
  return ok ? (
    <span>
      <CheckCircleFilled style={{ color: STATUS.good, marginRight: 6 }} />
      {yes}
    </span>
  ) : (
    <span>
      <CloseCircleFilled style={{ color: STATUS.critical, marginRight: 6 }} />
      {no}
    </span>
  );
}

export function OverviewPage() {
  const navigate = useNavigate();
  const { config, loading, error, reload } = useConfig();
  const health = useAsync(() => api.health(), []);
  const counts = useAsync(async () => {
    const [b, c, a] = await Promise.all([api.listBatches(), api.listCampaigns(), api.listAllocations()]);
    return {
      batches: b.items.length,
      campaigns: c.items.length,
      allocations: a.items.length,
      approved: a.items.filter((x) => x.status === 'approved').length,
      hasResponse: a.items.some((x) => x.method === 'response'),
      hasUplift: a.items.some((x) => x.method === 'uplift'),
    };
  }, []);

  const n = counts.data;
  const current = !n
    ? 0
    : n.batches === 0
      ? 0
      : n.campaigns === 0
        ? 1
        : n.allocations === 0
          ? 2
          : !(n.hasResponse && n.hasUplift)
            ? 3
            : n.approved === 0
              ? 4
              : 5;

  const flow = [
    { title: 'Nhập tập khách', description: n ? `${fmtInt(n.batches)} tập` : undefined, path: '/batches' },
    { title: 'Tạo kịch bản', description: n ? `${fmtInt(n.campaigns)} kịch bản` : undefined, path: '/campaigns' },
    { title: 'Chạy phân bổ', description: n ? `${fmtInt(n.allocations)} lần chạy` : undefined, path: '/allocate' },
    { title: 'So sánh', description: 'Response và Uplift', path: '/compare' },
    { title: 'Duyệt, xuất CSV', description: n ? `${fmtInt(n.approved)} đã duyệt` : undefined, path: '/history' },
    { title: 'Đánh giá', description: 'Q1–Q7, Qini', path: '/evaluation' },
  ];

  return (
    <>
      <PageHead
        title="Chọn ai để tặng K suất ưu đãi?"
        description="Hệ thống ước lượng mức tăng khả năng mua nhờ ưu đãi (uplift) của từng khách, rồi chọn tối đa K khách có uplift dương cao nhất, thay vì tặng cho người vốn đã định mua."
        extra={
          <Button
            icon={<ReloadOutlined />}
            onClick={() => {
              reload();
              health.reload();
              counts.reload();
            }}
          >
            Tải lại
          </Button>
        }
      />

      <div className="section-gap">
        <Card title="Quy trình demo">
          <Steps
            className="flow-steps"
            size="small"
            labelPlacement="vertical"
            current={current}
            onChange={(i) => navigate(flow[i].path)}
            items={flow.map((f) => ({ title: f.title, description: f.description }))}
          />
        </Card>

        {loading && !config && !error && <Card><Skeleton active /></Card>}

        {config && (
          <Row gutter={[16, 16]}>
            <Col xs={24} xl={14}>
              <Card title="Mô hình đang dùng" style={{ height: '100%' }}>
                <Descriptions
                  column={1}
                  size="small"
                  styles={{ label: { width: 190 } }}
                  items={[
                    { key: 'mv', label: 'Phiên bản model', children: <Typography.Text strong>{config.model_version ?? '—'}</Typography.Text> },
                    { key: 'fs', label: 'Phiên bản feature', children: config.feature_schema_version ?? '—' },
                    {
                      key: 'ds',
                      label: 'Dữ liệu huấn luyện',
                      children: (
                        <Space size={6} wrap>
                          {config.dataset.name}
                          {config.dataset.version && <Tag>{config.dataset.version}</Tag>}
                          {config.dataset.source_url && (
                            <a href={config.dataset.source_url} target="_blank" rel="noreferrer">
                              Nguồn
                            </a>
                          )}
                        </Space>
                      ),
                    },
                    {
                      key: 'tr',
                      label: 'Ưu đãi (treatment)',
                      children: (
                        <Space direction="vertical" size={2}>
                          <span>
                            {config.treatment.label}{' '}
                            {config.treatment.verified ? (
                              <Tag color="green">Đã xác minh</Tag>
                            ) : (
                              <Tag color="orange">Chưa xác minh</Tag>
                            )}
                          </span>
                          <span className="hint">
                            Mã: {config.treatment.treatment_id}. Nhận ưu đãi = {config.treatment.treatment_code}, không nhận ={' '}
                            {config.treatment.control_code}
                          </span>
                        </Space>
                      ),
                    },
                    { key: 'oc', label: 'Kết quả dự đoán (outcome)', children: config.outcome },
                    {
                      key: 'ready',
                      label: 'Trạng thái',
                      children: <YesNo ok={config.model_ready} yes="Sẵn sàng chấm điểm" no="Chưa sẵn sàng" />,
                    },
                  ]}
                />
              </Card>
            </Col>
            <Col xs={24} xl={10}>
              <Card title="Tình trạng hệ thống" style={{ height: '100%' }}>
                {health.error ? (
                  <ApiErrorAlert error={health.error} onRetry={health.reload} />
                ) : !health.data ? (
                  <Skeleton active paragraph={{ rows: 3 }} />
                ) : (
                  <Descriptions
                    column={1}
                    size="small"
                    items={[
                      { key: 'be', label: 'Backend', children: <YesNo ok yes="Hoạt động" no="" /> },
                      {
                        key: 'db',
                        label: 'Cơ sở dữ liệu',
                        children:
                          health.data.database === 'ok' ? (
                            <YesNo ok yes={DATABASE_LABEL.ok} no="" />
                          ) : health.data.database === 'error' ? (
                            <YesNo ok={false} yes="" no={DATABASE_LABEL.error} />
                          ) : (
                            <span className="hint">{DATABASE_LABEL.not_configured}</span>
                          ),
                      },
                      {
                        key: 'ms',
                        label: 'Model Service',
                        children: (
                          <Space direction="vertical" size={2}>
                            <YesNo ok={health.data.model_service.reachable} yes="Kết nối được" no="Không kết nối được" />
                            <YesNo ok={health.data.model_service.ready} yes="Đã nạp model" no="Chưa nạp xong model" />
                          </Space>
                        ),
                      },
                      { key: 'url', label: 'Địa chỉ Backend', children: <Typography.Text code>{API_BASE_URL}</Typography.Text> },
                    ]}
                  />
                )}
              </Card>
            </Col>

            <Col xs={24} xl={14}>
              <Card title="Ba chính sách được so sánh">
                <Table<MethodSpec>
                  rowKey="method"
                  size="small"
                  pagination={false}
                  dataSource={config.methods}
                  columns={[
                    { title: 'Phương pháp', dataIndex: 'method', render: (m: MethodSpec['method']) => <MethodTag method={m} /> },
                    { title: 'Cách chọn', dataIndex: 'method', render: (m: MethodSpec['method']) => METHOD_HINT[m] },
                    { title: 'Loại điểm', dataIndex: 'score_type', render: (t: MethodSpec['score_type']) => SCORE_TYPE_LABEL[t] },
                    {
                      title: 'Biến thể',
                      key: 'variants',
                      render: (_, m) =>
                        m.variants.length === 0 ? (
                          <span className="null-cell">—</span>
                        ) : (
                          <Space size={4} wrap>
                            {m.variants.map((v) => (
                              <Tag key={v} color={v === m.default_variant ? 'blue' : undefined}>
                                {VARIANT_LABEL[v]}
                                {v === m.default_variant ? ' (mặc định)' : ''}
                              </Tag>
                            ))}
                          </Space>
                        ),
                    },
                  ]}
                />
              </Card>
            </Col>
            <Col xs={24} xl={10}>
              <Card title="Giới hạn và giá trị mặc định">
                <Descriptions
                  column={1}
                  size="small"
                  items={[
                    { key: 'mb', label: 'Số khách tối đa mỗi tập', children: fmtInt(config.limits.max_customers_per_batch) },
                    { key: 'mk', label: 'K tối đa', children: fmtInt(config.limits.max_k) },
                    { key: 'db', label: 'Hạn mức mặc định', children: fmtBudget(config.defaults.budget) },
                    { key: 'dm', label: 'Phương pháp mặc định', children: <MethodTag method={config.defaults.method} /> },
                    { key: 'dv', label: 'Biến thể mặc định', children: config.defaults.variant ?? '—' },
                    { key: 'ds', label: 'Seed mặc định (Random)', children: config.defaults.seed },
                  ]}
                />
              </Card>
            </Col>

            <Col span={24}>
              <Collapse
                items={[
                  {
                    key: 'features',
                    label: `Danh sách feature mô hình cần (${config.features.length} feature, ${
                      config.features.filter((f) => f.required).length
                    } bắt buộc)`,
                    children: (
                      <Table<FeatureSpec>
                        rowKey="name"
                        size="small"
                        pagination={false}
                        dataSource={config.features}
                        columns={[
                          { title: 'Tên cột', dataIndex: 'name' },
                          { title: 'Kiểu', dataIndex: 'type' },
                          {
                            title: 'Bắt buộc',
                            dataIndex: 'required',
                            render: (r: boolean) => (r ? <Tag color="blue">Bắt buộc</Tag> : <Tag>Tùy chọn</Tag>),
                          },
                          { title: 'Mô tả', dataIndex: 'description', render: (d?: string | null) => d ?? '—' },
                        ]}
                      />
                    ),
                  },
                ]}
              />
            </Col>
          </Row>
        )}
      </div>
    </>
  );
}
