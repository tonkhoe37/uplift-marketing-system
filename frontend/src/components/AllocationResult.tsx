import { CheckCircleFilled, CheckOutlined, SafetyCertificateOutlined, SearchOutlined } from '@ant-design/icons';
import { Alert, App, Button, Card, Col, Descriptions, Input, Popconfirm, Row, Space, Table, Tabs, Tag, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMemo, useState, type ReactNode } from 'react';
import { api } from '../api/endpoints';
import { userMessage } from '../api/errors';
import type { AllocatedCustomer, Allocation, Reason, SelectedCustomer } from '../api/types';
import { fmtBudget, fmtDateTime, fmtInt } from '../lib/format';
import { REASON_COLOR, REASON_LABEL, SCORE_TYPE_LABEL, STATUS_LABEL } from '../lib/labels';
import { ExportButtons } from './ExportButtons';
import { MethodTag } from './MethodTag';
import { Score } from './Num';

interface Props {
  allocation: Allocation;
  onChange?: (allocation: Allocation) => void;
  campaignName?: string;
  batchName?: string;
  extraActions?: ReactNode;
}

type Row = AllocatedCustomer & { order: number };

const nullsLast = (a: number | null, b: number | null) => {
  if (a === null && b === null) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  return a - b;
};

function Metric({ label, value, suffix }: { label: ReactNode; value: ReactNode; suffix?: ReactNode }) {
  return (
    <div>
      <div className="hint">{label}</div>
      <div style={{ fontSize: 20, fontWeight: 600, lineHeight: 1.3 }}>
        {value}
        {suffix && <span className="hint" style={{ fontWeight: 400, marginLeft: 6 }}>{suffix}</span>}
      </div>
    </div>
  );
}

const idCell = (id: string) => <span style={{ whiteSpace: 'pre' }}>{id}</span>;

/**
 * Kết quả một lần phân bổ (mục D1.4). Chỉ HIỂN THỊ dữ liệu Backend trả về:
 * không tự tính điểm, không sắp xếp lại (người dùng có thể bấm tiêu đề cột để sắp xếp khi xem).
 */
export function AllocationResult({ allocation, onChange, campaignName, batchName, extraActions }: Props) {
  const { message } = App.useApp();
  const [approving, setApproving] = useState(false);
  const [search, setSearch] = useState('');
  const isUplift = allocation.method === 'uplift';
  const scoreTitle = SCORE_TYPE_LABEL[allocation.score_type];

  const byId = useMemo(
    () => new Map(allocation.all_customers.map((c) => [c.customer_id, c])),
    [allocation.all_customers],
  );
  const rows: Row[] = useMemo(
    () => allocation.all_customers.map((c, i) => ({ ...c, order: i + 1 })),
    [allocation.all_customers],
  );
  const filteredRows = useMemo(
    () => (search ? rows.filter((r) => r.customer_id.includes(search)) : rows),
    [rows, search],
  );

  const approve = async () => {
    setApproving(true);
    try {
      const summary = await api.approveAllocation(allocation.allocation_id);
      onChange?.({ ...allocation, ...summary });
      message.success('Đã phê duyệt phương án phân bổ.');
    } catch (e) {
      message.error(userMessage(e));
    } finally {
      setApproving(false);
    }
  };

  const scoreHeader = (
    <Tooltip title={`${scoreTitle}. Đây là điểm DỰ ĐOÁN của mô hình, không phải doanh thu thật.`}>
      <span>Điểm dự đoán</span>
    </Tooltip>
  );

  const selectedColumns: ColumnsType<SelectedCustomer> = [
    { title: 'Hạng', dataIndex: 'rank', width: 90, sorter: (a, b) => a.rank - b.rank },
    { title: 'customer_id', dataIndex: 'customer_id', render: idCell },
    { title: scoreHeader, dataIndex: 'score', align: 'right', render: (v: number) => <Score value={v} />, sorter: (a, b) => a.score - b.score },
    {
      title: <Tooltip title="Khả năng mua nếu được tặng ưu đãi (chỉ có ở Uplift)">p_treated</Tooltip>,
      key: 'p_treated',
      align: 'right',
      render: (_, r) => <Score value={byId.get(r.customer_id)?.p_treated ?? null} />,
    },
    {
      title: <Tooltip title="Khả năng mua nếu không được tặng (chỉ có ở Uplift)">p_control</Tooltip>,
      key: 'p_control',
      align: 'right',
      render: (_, r) => <Score value={byId.get(r.customer_id)?.p_control ?? null} />,
    },
  ];

  const allColumns: ColumnsType<Row> = [
    { title: 'Thứ tự nhập', dataIndex: 'order', width: 110, sorter: (a, b) => a.order - b.order },
    { title: 'customer_id', dataIndex: 'customer_id', render: idCell },
    {
      title: 'Đủ điều kiện',
      dataIndex: 'eligible',
      width: 120,
      filters: [
        { text: 'Có', value: true },
        { text: 'Không', value: false },
      ],
      onFilter: (v, r) => r.eligible === v,
      render: (v: boolean) => (v ? 'Có' : <Tag color="red">Không</Tag>),
    },
    { title: scoreHeader, dataIndex: 'score', align: 'right', render: (v: number | null) => <Score value={v} />, sorter: (a, b) => nullsLast(a.score, b.score) },
    ...(isUplift
      ? ([
          { title: 'p_treated', dataIndex: 'p_treated', align: 'right', render: (v: number | null) => <Score value={v} /> },
          { title: 'p_control', dataIndex: 'p_control', align: 'right', render: (v: number | null) => <Score value={v} /> },
        ] as ColumnsType<Row>)
      : []),
    { title: 'Hạng', dataIndex: 'rank', width: 90, render: (v: number | null) => v ?? <span className="null-cell">—</span>, sorter: (a, b) => nullsLast(a.rank, b.rank) },
    {
      title: 'Được chọn',
      dataIndex: 'selected',
      width: 110,
      align: 'center',
      render: (v: boolean) => (v ? <CheckOutlined style={{ color: '#0ca30c' }} aria-label="Được chọn" /> : null),
    },
    {
      title: 'Lý do',
      dataIndex: 'reason',
      width: 200,
      filters: (Object.keys(REASON_LABEL) as Reason[]).map((r) => ({ text: REASON_LABEL[r], value: r })),
      onFilter: (v, r) => r.reason === v,
      render: (v: Reason) => <Tag color={REASON_COLOR[v]}>{REASON_LABEL[v]}</Tag>,
    },
  ];

  const { stats } = allocation;
  const fewerThanK = isUplift && allocation.selected_count < allocation.k_effective;

  return (
    <div className="section-gap">
      <Card>
        <Space wrap size={[8, 8]} style={{ marginBottom: 12 }}>
          <MethodTag method={allocation.method} variant={allocation.variant} />
          {allocation.status === 'approved' ? (
            <Tag color="green" icon={<CheckCircleFilled />}>
              {STATUS_LABEL.approved}
            </Tag>
          ) : (
            <Tag>{STATUS_LABEL.draft}</Tag>
          )}
          {allocation.mock_model && <Tag color="orange">MOCK</Tag>}
          <Typography.Text type="secondary">Tạo lúc {fmtDateTime(allocation.created_at)}</Typography.Text>
        </Space>

        <Descriptions
          size="small"
          column={{ xs: 1, sm: 2, lg: 3 }}
          items={[
            { key: 'id', label: 'Mã phân bổ', children: <Typography.Text copyable>{allocation.allocation_id}</Typography.Text> },
            { key: 'cmp', label: 'Kịch bản', children: campaignName ?? allocation.campaign_id },
            { key: 'bat', label: 'Tập khách', children: batchName ?? allocation.batch_id },
            { key: 'model', label: 'Phiên bản model', children: allocation.model_version },
            { key: 'schema', label: 'Phiên bản feature', children: allocation.feature_schema_version },
            { key: 'type', label: 'Loại điểm', children: scoreTitle },
            ...(allocation.method === 'random' ? [{ key: 'seed', label: 'Seed', children: allocation.seed }] : []),
            ...(allocation.approved_at
              ? [{ key: 'approved', label: 'Phê duyệt lúc', children: fmtDateTime(allocation.approved_at) }]
              : []),
          ]}
        />
      </Card>

      <div className="ticket">
        <div className="ticket-stub">
          <div className="k-label">K hiệu lực</div>
          <div className="k-value num">{fmtInt(allocation.k_effective)}</div>
          <div className="k-label">suất ưu đãi tối đa</div>
        </div>
        <div className="ticket-body">
          <Row gutter={[32, 16]}>
            <Col>
              <Metric label="Đã chọn" value={fmtInt(allocation.selected_count)} suffix={`/ ${fmtInt(allocation.eligible_customers)} khách đủ điều kiện`} />
            </Col>
            <Col>
              <Metric label="Tổng khách trong tập" value={fmtInt(allocation.total_customers)} />
            </Col>
            <Col>
              <Metric label="Hạn mức áp dụng" value={<span style={{ fontSize: 16 }}>{fmtBudget(allocation.budget)}</span>} />
            </Col>
          </Row>
          <Row gutter={[32, 16]} style={{ marginTop: 16 }}>
            <Col>
              <Metric label="Điểm dự đoán trung bình (người được chọn)" value={<Score value={stats.average_selected_score} />} />
            </Col>
            <Col>
              <Metric label="Nhỏ nhất" value={<Score value={stats.min_selected_score} />} />
            </Col>
            <Col>
              <Metric label="Lớn nhất" value={<Score value={stats.max_selected_score} />} />
            </Col>
            {isUplift && (
              <Col>
                <Metric label="Số khách có uplift dự đoán > 0" value={fmtInt(stats.positive_score_count)} />
              </Col>
            )}
          </Row>
          <div className="hint" style={{ marginTop: 12 }}>
            Các con số trên là điểm dự đoán của mô hình, không phải doanh thu hay số đơn hàng thật.
          </div>
        </div>
      </div>

      {fewerThanK && (
        <Alert
          type="info"
          showIcon
          message={`Uplift chỉ chọn ${fmtInt(allocation.selected_count)} / ${fmtInt(allocation.k_effective)} suất`}
          description="Phương pháp Uplift chỉ tặng cho khách có điểm dự đoán lớn hơn 0 (ưu đãi giúp tăng khả năng mua), nên có thể chọn ít hơn K."
        />
      )}

      <Card>
        <Space wrap style={{ width: '100%', justifyContent: 'space-between' }}>
          <Space wrap>
            {allocation.status === 'draft' ? (
              <Popconfirm
                title="Phê duyệt phương án này?"
                description="Đây chỉ là bước ghi nhận phê duyệt, hệ thống không phát hành voucher thật."
                okText="Phê duyệt"
                cancelText="Hủy"
                onConfirm={approve}
              >
                <Button type="primary" icon={<SafetyCertificateOutlined />} loading={approving}>
                  Phê duyệt
                </Button>
              </Popconfirm>
            ) : (
              <Tag color="green" icon={<CheckCircleFilled />} style={{ padding: '4px 10px' }}>
                Đã phê duyệt lúc {fmtDateTime(allocation.approved_at)}
              </Tag>
            )}
            <ExportButtons allocationId={allocation.allocation_id} />
          </Space>
          {extraActions}
        </Space>
      </Card>

      <Card styles={{ body: { paddingTop: 8 } }}>
        <Tabs
          items={[
            {
              key: 'selected',
              label: `Khách được chọn (${fmtInt(allocation.selected_customers.length)})`,
              children: (
                <Table<SelectedCustomer>
                  rowKey="customer_id"
                  size="small"
                  columns={selectedColumns}
                  dataSource={allocation.selected_customers}
                  pagination={{ pageSize: 20, showSizeChanger: true, pageSizeOptions: [20, 50, 100] }}
                  locale={{ emptyText: 'Không có khách nào được chọn.' }}
                />
              ),
            },
            {
              key: 'all',
              label: `Tất cả khách (${fmtInt(allocation.all_customers.length)})`,
              children: (
                <>
                  <Input
                    allowClear
                    prefix={<SearchOutlined />}
                    placeholder="Tìm customer_id"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                    style={{ maxWidth: 280, marginBottom: 12 }}
                  />
                  <Table<Row>
                    rowKey="customer_id"
                    size="small"
                    columns={allColumns}
                    dataSource={filteredRows}
                    pagination={{ pageSize: 20, showSizeChanger: true, pageSizeOptions: [20, 50, 100] }}
                    scroll={{ x: 900 }}
                  />
                </>
              ),
            },
          ]}
        />
      </Card>
    </div>
  );
}
