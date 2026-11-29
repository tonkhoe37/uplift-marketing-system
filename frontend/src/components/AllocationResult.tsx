import { CheckCircleFilled, CheckOutlined, SafetyCertificateOutlined, SearchOutlined } from '@ant-design/icons';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Collapse,
  Descriptions,
  Drawer,
  Input,
  Popconfirm,
  Row,
  Space,
  Table,
  Tabs,
  Tag,
  Tooltip,
  Typography,
} from 'antd';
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
import { AllocationAnalysis, CustomerExplanation } from './AllocationAnalysis';
import { fmtRatioPct, fmtNum } from '../lib/format';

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
        {suffix && (
          <span className="hint" style={{ fontWeight: 400, marginLeft: 6 }}>
            {suffix}
          </span>
        )}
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
  const [customerId, setCustomerId] = useState<string | null>(null);
  const isUplift = allocation.method === 'uplift';
  const displayScore = (v: number | null) =>
    isUplift ? (
      v === null ? (
        '—'
      ) : (
        `${fmtNum(v * 100, 2)} điểm %`
      )
    ) : allocation.method === 'response' ? (
      fmtRatioPct(v)
    ) : (
      <Score value={v} />
    );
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
    <Tooltip title={`${scoreTitle}. ${allocation.method === 'random' ? 'Chỉ dùng để xếp hạng ngẫu nhiên.' : 'Đây là dự đoán, không phải kết quả mua hàng quan sát.'}`}>
      <span>{isUplift ? 'Uplift dự đoán' : allocation.method === 'response' ? 'Xác suất mua dự đoán' : 'Điểm ngẫu nhiên'}</span>
    </Tooltip>
  );

  const selectedColumns: ColumnsType<SelectedCustomer> = [
    { title: 'Hạng', dataIndex: 'rank', width: 90, sorter: (a, b) => a.rank - b.rank },
    {
      title: 'Mã khách hàng',
      dataIndex: 'customer_id',
      render: (id: string) => (
        <Button type="link" onClick={() => setCustomerId(id)}>
          {idCell(id)}
        </Button>
      ),
    },
    {
      title: scoreHeader,
      dataIndex: 'score',
      align: 'right',
      render: (v: number) => displayScore(v),
      sorter: (a, b) => a.score - b.score,
    },
    ...(isUplift
      ? ([
          {
            title: 'Xác suất mua có can thiệp',
            key: 'p_treated',
            align: 'right',
            render: (_, r) => fmtRatioPct(byId.get(r.customer_id)?.p_treated),
          },
          {
            title: 'Xác suất mua không can thiệp',
            key: 'p_control',
            align: 'right',
            render: (_, r) => fmtRatioPct(byId.get(r.customer_id)?.p_control),
          },
        ] as ColumnsType<SelectedCustomer>)
      : []),
  ];

  const allColumns: ColumnsType<Row> = [
    { title: 'Thứ tự nhập', dataIndex: 'order', width: 110, sorter: (a, b) => a.order - b.order },
    {
      title: 'Mã khách hàng',
      dataIndex: 'customer_id',
      render: (id: string) => (
        <Button type="link" onClick={() => setCustomerId(id)}>
          {idCell(id)}
        </Button>
      ),
    },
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
    {
      title: scoreHeader,
      dataIndex: 'score',
      align: 'right',
      render: (v: number | null) => displayScore(v),
      sorter: (a, b) => nullsLast(a.score, b.score),
    },
    ...(isUplift
      ? ([
          { title: 'Xác suất mua có can thiệp', dataIndex: 'p_treated', align: 'right', render: (v: number | null) => fmtRatioPct(v) },
          {
            title: 'Xác suất mua không can thiệp',
            dataIndex: 'p_control',
            align: 'right',
            render: (v: number | null) => fmtRatioPct(v),
          },
        ] as ColumnsType<Row>)
      : []),
    {
      title: 'Hạng',
      dataIndex: 'rank',
      width: 90,
      render: (v: number | null) => v ?? <span className="null-cell">—</span>,
      sorter: (a, b) => nullsLast(a.rank, b.rank),
    },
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
  const fewerThanK = allocation.selected_count < allocation.k_effective;
  const capacityGap = Math.max(0, allocation.k_effective - allocation.eligible_customers);
  const scoreGap = Math.max(0, Math.min(allocation.k_effective, allocation.eligible_customers) - allocation.selected_count);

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
            { key: 'cmp', label: 'Kịch bản', children: campaignName ?? allocation.campaign_id },
            { key: 'bat', label: 'Tập khách', children: batchName ?? allocation.batch_id },
            { key: 'type', label: 'Loại điểm', children: scoreTitle },

            ...(allocation.approved_at
              ? [{ key: 'approved', label: 'Phê duyệt lúc', children: fmtDateTime(allocation.approved_at) }]
              : []),
          ]}
        />
      </Card>

      <div className="ticket">
        <div className="ticket-stub">
          <div className="k-label">Hạn mức phân bổ</div>
          <div className="k-value num">{fmtInt(allocation.k_effective)}</div>
          <div className="k-label">suất ưu đãi tối đa</div>
        </div>
        <div className="ticket-body">
          <Row gutter={[32, 16]}>
            <Col>
              <Metric
                label="Đã chọn"
                value={fmtInt(allocation.selected_count)}
                suffix={`/ ${fmtInt(allocation.eligible_customers)} khách đủ điều kiện`}
              />
            </Col>
            <Col>
              <Metric
                label="Suất chưa sử dụng"
                value={fmtInt(Math.max(0, allocation.k_effective - allocation.selected_count))}
              />
            </Col>
            <Col>
              <Metric label="Tổng khách trong tập" value={fmtInt(allocation.total_customers)} />
            </Col>
            <Col>
              <Metric
                label="Hạn mức áp dụng"
                value={<span style={{ fontSize: 16 }}>{fmtBudget(allocation.budget)}</span>}
              />
            </Col>
          </Row>
          {allocation.method !== 'random' && <Row gutter={[32, 16]} style={{ marginTop: 16 }}>
            <Col>
              <Metric
                label={isUplift ? 'Uplift trung bình nhóm được chọn' : 'Xác suất mua trung bình nhóm được chọn'}
                value={displayScore(stats.average_selected_score)}
              />
            </Col>
            <Col>
              <Metric label="Điểm thấp nhất nhóm được chọn" value={displayScore(stats.min_selected_score)} />
            </Col>
            <Col>
              <Metric label="Điểm cao nhất nhóm được chọn" value={displayScore(stats.max_selected_score)} />
            </Col>
            {isUplift && (
              <Col>
                <Metric label="Số khách có uplift dự đoán > 0" value={fmtInt(stats.positive_score_count)} />
              </Col>
            )}
          </Row>}
          <div className="hint" style={{ marginTop: 12 }}>
            Các xác suất và uplift là dự đoán; không phải kết quả mua hàng quan sát. Điểm Random chỉ dùng để xếp hạng.
          </div>
        </div>
      </div>

      {fewerThanK && (
        <Alert
          type="info"
          showIcon
          message={`Đã chọn ${fmtInt(allocation.selected_count)} / ${fmtInt(allocation.k_effective)} suất`}
          description={<>{capacityGap > 0 && <div>{fmtInt(capacityGap)} suất vượt số khách đủ điều kiện.</div>}{scoreGap > 0 && <div>{fmtInt(scoreGap)} suất {isUplift ? 'chưa dùng do không đủ khách có uplift dương' : 'chưa sử dụng trong phạm vi khách đủ điều kiện'}.</div>}</>}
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

      <AllocationAnalysis key={allocation.allocation_id} allocation={allocation} />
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
                    placeholder="Tìm mã khách hàng"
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
      <Collapse
        items={[
          {
            key: 'technical',
            label: 'Thông tin kỹ thuật để tái lập',
            children: (
              <Descriptions
                column={1}
                size="small"
                items={[
                  { key: 'id', label: 'Mã phân bổ', children: allocation.allocation_id },
                  { key: 'model', label: 'Phiên bản mô hình', children: allocation.model_version },
                  { key: 'schema', label: 'Phiên bản đặc trưng', children: allocation.feature_schema_version },
                  { key: 'seed', label: 'Seed', children: allocation.seed },
                ]}
              />
            ),
          },
        ]}
      />
      <Drawer title="Chi tiết khách hàng" open={customerId !== null} onClose={() => setCustomerId(null)}>
        {customerId && <CustomerExplanation allocation={allocation} customerId={customerId} />}
        <p className="hint">Căn cứ quyết định theo quy tắc phân bổ, không phải mức đóng góp của từng đặc trưng.</p>
      </Drawer>
    </div>
  );
}
