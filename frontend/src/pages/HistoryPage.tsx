import { CheckCircleFilled, EyeOutlined, ReloadOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { App, Button, Card, Empty, Popconfirm, Select, Space, Table, Tag, Tooltip } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/endpoints';
import { userMessage } from '../api/errors';
import type { AllocationSummary } from '../api/types';
import { ApiErrorAlert } from '../components/ApiErrorAlert';
import { ExportButtons } from '../components/ExportButtons';
import { MethodTag } from '../components/MethodTag';
import { PageHead } from '../components/PageHead';
import { useAsync } from '../hooks/useAsync';
import { fmtBudget, fmtDateTime, fmtInt } from '../lib/format';
import { STATUS_LABEL } from '../lib/labels';

/** Lịch sử các lần phân bổ (GET /allocations, mới nhất trước - thứ tự do Backend trả về). */
export function HistoryPage() {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [campaignId, setCampaignId] = useState<string | undefined>();
  const [batchId, setBatchId] = useState<string | undefined>();
  const [approving, setApproving] = useState<string | null>(null);
  const campaigns = useAsync(() => api.listCampaigns(), []);
  const batches = useAsync(() => api.listBatches(), []);
  const list = useAsync(() => api.listAllocations({ campaign_id: campaignId, batch_id: batchId }), [campaignId, batchId]);

  const campaignName = (id: string) => campaigns.data?.items.find((c) => c.campaign_id === id)?.name ?? id;
  const batchName = (id: string) => batches.data?.items.find((b) => b.batch_id === id)?.name ?? id;

  const approve = async (id: string) => {
    setApproving(id);
    try {
      const summary = await api.approveAllocation(id);
      if (list.data) {
        list.setData({ items: list.data.items.map((a) => (a.allocation_id === id ? summary : a)) });
      }
      message.success('Đã phê duyệt.');
    } catch (e) {
      message.error(userMessage(e));
    } finally {
      setApproving(null);
    }
  };

  const columns: ColumnsType<AllocationSummary> = [
    {
      title: 'Thời gian tạo',
      dataIndex: 'created_at',
      width: 120,
      render: (v: string) => {
        const [time, date] = fmtDateTime(v).split(' ');
        return (
          <div>
            <div className="num">{time}</div>
            <div className="hint">{date}</div>
          </div>
        );
      },
    },
    {
      title: 'Phương pháp',
      key: 'method',
      width: 155,
      render: (_, r) => (
        <Space direction="vertical" size={2}>
          <MethodTag method={r.method} variant={r.variant} />
          {r.mock_model && (
            <Tag color="orange" style={{ marginInlineEnd: 0 }}>
              MOCK
            </Tag>
          )}
        </Space>
      ),
      filters: [
        { text: 'Random', value: 'random' },
        { text: 'Response', value: 'response' },
        { text: 'Uplift', value: 'uplift' },
      ],
      onFilter: (v, r) => r.method === v,
    },
    {
      title: 'Kịch bản / Tập khách',
      key: 'cb',
      width: 190,
      ellipsis: true,
      render: (_, r) => (
        <div style={{ overflow: 'hidden' }}>
          <div style={{ overflow: 'hidden', textOverflow: 'ellipsis' }} title={campaignName(r.campaign_id)}>
            {campaignName(r.campaign_id)}
          </div>
          <div className="hint" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }} title={batchName(r.batch_id)}>
            {batchName(r.batch_id)}
          </div>
        </div>
      ),
    },
    {
      title: 'K / được chọn',
      key: 'k',
      width: 115,
      align: 'right',
      render: (_, r) => (
        <Tooltip title={`Hạn mức: ${fmtBudget(r.budget)}`}>
          <div className="num">
            K = {fmtInt(r.k_effective)}
            {r.budget.k_pct !== null && <span className="hint"> ({r.budget.k_pct}%)</span>}
          </div>
          <div className="hint">chọn {fmtInt(r.selected_count)}</div>
        </Tooltip>
      ),
    },
    { title: 'Phiên bản model', dataIndex: 'model_version', width: 120, ellipsis: true },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      width: 120,
      render: (s: AllocationSummary['status'], r) =>
        s === 'approved' ? (
          <Tooltip title={`Phê duyệt lúc ${fmtDateTime(r.approved_at)}`}>
            <Tag color="green" icon={<CheckCircleFilled />}>
              {STATUS_LABEL.approved}
            </Tag>
          </Tooltip>
        ) : (
          <Tag>{STATUS_LABEL.draft}</Tag>
        ),
    },
    {
      title: 'Thao tác',
      key: 'actions',
      fixed: 'right',
      width: 255,
      render: (_, r) => (
        <Space size={6}>
          <Button size="small" icon={<EyeOutlined />} onClick={() => navigate(`/allocations/${encodeURIComponent(r.allocation_id)}`)}>
            Xem
          </Button>
          {r.status === 'draft' && (
            <Popconfirm
              title="Phê duyệt phương án này?"
              description="Chỉ ghi nhận phê duyệt, không phát hành voucher thật."
              okText="Phê duyệt"
              cancelText="Hủy"
              onConfirm={() => approve(r.allocation_id)}
            >
              <Button size="small" icon={<SafetyCertificateOutlined />} loading={approving === r.allocation_id}>
                Duyệt
              </Button>
            </Popconfirm>
          )}
          <ExportButtons allocationId={r.allocation_id} compact />
        </Space>
      ),
    },
  ];

  return (
    <>
      <PageHead
        title="Lịch sử và phê duyệt"
        description="Mỗi lần chạy được lưu kèm phiên bản model để xem lại và tái lập kết quả. Phê duyệt và tải CSV ngay tại đây."
      />
      <Card
        title={
          <Space wrap>
            <Select
              allowClear
              placeholder="Lọc theo kịch bản"
              style={{ width: 240 }}
              value={campaignId}
              onChange={setCampaignId}
              options={(campaigns.data?.items ?? []).map((c) => ({ value: c.campaign_id, label: c.name }))}
            />
            <Select
              allowClear
              placeholder="Lọc theo tập khách"
              style={{ width: 240 }}
              value={batchId}
              onChange={setBatchId}
              options={(batches.data?.items ?? []).map((b) => ({ value: b.batch_id, label: b.name }))}
            />
          </Space>
        }
        extra={
          <Button size="small" icon={<ReloadOutlined />} onClick={list.reload} loading={list.loading}>
            Tải lại
          </Button>
        }
      >
        {list.error !== null && <ApiErrorAlert error={list.error} onRetry={list.reload} style={{ marginBottom: 12 }} />}
        <Table<AllocationSummary>
          rowKey="allocation_id"
          columns={columns}
          dataSource={list.data?.items ?? []}
          loading={list.loading && !list.data}
          pagination={{ pageSize: 15 }}
          scroll={{ x: 1075 }}
          locale={{ emptyText: <Empty description="Chưa có lần phân bổ nào." /> }}
        />
      </Card>
    </>
  );
}
