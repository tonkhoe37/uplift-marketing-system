import { PlayCircleOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Col, Empty, Form, Row, Select, Skeleton, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/endpoints';
import { useConfig } from '../context/ConfigContext';
import type { Allocation, AllocationSummary } from '../api/types';
import { ApiErrorAlert } from '../components/ApiErrorAlert';
import { ChartCard } from '../components/ChartCard';
import {
  CompareScatter,
  isLogScale,
  GROUP_META,
  type CompareGroup,
  type ComparePoint,
} from '../components/charts/CompareScatter';
import { PageHead } from '../components/PageHead';
import { useAsync } from '../hooks/useAsync';
import { fmtDateTime, fmtInt, fmtRatioPct, fmtNum } from '../lib/format';
import { methodLabel } from '../lib/labels';

function runLabel(r: AllocationSummary): string {
  return `${methodLabel(r.method, r.variant)}, K = ${fmtInt(r.k_effective)}, chọn ${fmtInt(r.selected_count)} (${fmtDateTime(r.created_at)})`;
}

/** Ghép hai lần chạy: chỉ đếm và gán nhóm, KHÔNG tính thêm chỉ số nào (mục D1.4). */
function joinRuns(resp: Allocation, upl: Allocation) {
  const respRank = new Map(resp.selected_customers.map((s) => [s.customer_id, s.rank]));
  const upRank = new Map(upl.selected_customers.map((s) => [s.customer_id, s.rank]));
  let both = 0;
  let onlyResponse = 0;
  for (const id of respRank.keys()) {
    if (upRank.has(id)) both++;
    else onlyResponse++;
  }
  const onlyUplift = upRank.size - both;

  const points: ComparePoint[] = [];
  for (const c of upl.all_customers) {
    if (c.p_treated === null || c.p_control === null) continue;
    const inResp = respRank.has(c.customer_id);
    const inUp = upRank.has(c.customer_id);
    const group: CompareGroup = inResp && inUp ? 'both' : inResp ? 'response' : inUp ? 'uplift' : 'none';
    points.push({
      customer_id: c.customer_id,
      x: c.p_control,
      y: c.p_treated,
      score: c.score,
      group,
      responseRank: respRank.get(c.customer_id) ?? null,
      upliftRank: upRank.get(c.customer_id) ?? null,
    });
  }
  const none = upl.all_customers.filter(
    (c) => c.eligible && !respRank.has(c.customer_id) && !upRank.has(c.customer_id),
  ).length;
  return { both, onlyResponse, onlyUplift, none, points };
}

function CountBlock({ group, value, note }: { group: CompareGroup; value: number; note: string }) {
  return (
    <Card size="small" style={{ height: '100%' }}>
      <div className="hint">
        <span className="legend-dot" style={{ background: GROUP_META[group].color }} />
        {GROUP_META[group].label}
      </div>
      <div style={{ fontSize: 30, fontWeight: 700, lineHeight: 1.2 }}>{fmtInt(value)}</div>
      <div className="hint">{note}</div>
    </Card>
  );
}

export function ComparePage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { config } = useConfig();
  const defaultVariant = config?.methods.find((m) => m.method === 'uplift')?.default_variant;
  const batches = useAsync(() => api.listBatches(), []);
  const batchId = params.get('batch') ?? batches.data?.items[0]?.batch_id ?? null;
  const runs = useAsync(
    () =>
      batchId ? api.listAllocations({ batch_id: batchId }) : Promise.resolve({ items: [] as AllocationSummary[] }),
    [batchId],
  );
  const responseRuns = useMemo(() => (runs.data?.items ?? []).filter((r) => r.method === 'response'), [runs.data]);
  const upliftRuns = useMemo(() => (runs.data?.items ?? []).filter((r) => r.method === 'uplift'), [runs.data]);

  const pick = (key: string, list: AllocationSummary[]) => {
    const fromUrl = params.get(key);
    return list.some((r) => r.allocation_id === fromUrl) ? (fromUrl as string) : (list[0]?.allocation_id ?? null);
  };
  const responseId = pick('response', responseRuns);
  const matchingResponse = responseRuns.find((r) => r.allocation_id === responseId);
  // Lần chạy Uplift cùng điều kiện với Response; ưu tiên biến thể mặc định của model (vd. S-Learner).
  const matches = upliftRuns.filter(
    (r) =>
      matchingResponse &&
      r.k_effective === matchingResponse.k_effective &&
      r.campaign_id === matchingResponse.campaign_id &&
      r.model_version === matchingResponse.model_version &&
      r.feature_schema_version === matchingResponse.feature_schema_version &&
      r.mock_model === matchingResponse.mock_model,
  );
  const match = matches.find((r) => r.variant === defaultVariant) ?? matches[0];
  const upliftId = upliftRuns.some((r) => r.allocation_id === params.get('uplift'))
    ? params.get('uplift')
    : (match?.allocation_id ?? pick('uplift', upliftRuns));

  const details = useAsync(async () => {
    if (!responseId || !upliftId) return null;
    const [resp, upl] = await Promise.all([api.getAllocation(responseId), api.getAllocation(upliftId)]);
    return { resp, upl };
  }, [responseId, upliftId]);

  const joined = useMemo(() => (details.data ? joinRuns(details.data.resp, details.data.upl) : null), [details.data]);
  const logScale = joined ? isLogScale(joined.points) : false;

  const setParam = (key: string, value: string | null) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key === 'batch') {
      next.delete('response');
      next.delete('uplift');
    }
    setParams(next, { replace: true });
  };

  const tableColumns: ColumnsType<ComparePoint> = [
    {
      title: 'Mã khách hàng',
      dataIndex: 'customer_id',
      render: (v: string) => <span style={{ whiteSpace: 'pre' }}>{v}</span>,
    },
    {
      title: 'Nhóm',
      dataIndex: 'group',
      filters: (Object.keys(GROUP_META) as CompareGroup[]).map((g) => ({ text: GROUP_META[g].label, value: g })),
      onFilter: (v, r) => r.group === v,
      render: (g: CompareGroup) => (
        <span>
          <span className="legend-dot" style={{ background: GROUP_META[g].color }} />
          {GROUP_META[g].label}
        </span>
      ),
    },
    {
      title: 'Không ưu đãi',
      dataIndex: 'x',
      align: 'right',
      render: (v: number) => fmtRatioPct(v),
      sorter: (a, b) => a.x - b.x,
    },
    {
      title: 'Có ưu đãi',
      dataIndex: 'y',
      align: 'right',
      render: (v: number) => fmtRatioPct(v),
      sorter: (a, b) => a.y - b.y,
    },
    {
      title: 'Uplift dự đoán',
      dataIndex: 'score',
      align: 'right',
      render: (v: number | null) => (v === null ? '—' : `${fmtNum(v * 100, 2)} điểm %`),
      sorter: (a, b) => (a.score ?? 0) - (b.score ?? 0),
    },
    { title: 'Hạng Response', dataIndex: 'responseRank', align: 'right', render: (v: number | null) => v ?? '—' },
    { title: 'Hạng Uplift', dataIndex: 'upliftRank', align: 'right', render: (v: number | null) => v ?? '—' },
  ];

  const resp = details.data?.resp.allocation_id === responseId ? details.data?.resp : undefined;
  const upl = details.data?.upl.allocation_id === upliftId ? details.data?.upl : undefined;
  const compatible =
    !!resp &&
    !!upl &&
    resp.batch_id === upl.batch_id &&
    resp.campaign_id === upl.campaign_id &&
    resp.k_effective === upl.k_effective &&
    resp.model_version === upl.model_version &&
    resp.feature_schema_version === upl.feature_schema_version &&
    resp.mock_model === upl.mock_model;
  const missing = runs.data && (responseRuns.length === 0 || upliftRuns.length === 0);

  return (
    <>
      <PageHead
        title="So sánh Response và Uplift"
        description="Đối chiếu danh sách được chọn và xác suất dự đoán trên cùng điều kiện phân bổ."
      />

      <div className="section-gap">
        <Card>
          <Form layout="vertical">
            <Row gutter={16}>
              <Col xs={24} lg={8}>
                <Form.Item label="Tập khách" style={{ marginBottom: 0 }}>
                  <Select
                    value={batchId ?? undefined}
                    placeholder="Chọn tập khách"
                    loading={batches.loading}
                    onChange={(v: string) => setParam('batch', v)}
                    options={(batches.data?.items ?? []).map((b) => ({ value: b.batch_id, label: b.name }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} lg={8}>
                <Form.Item label="Phương án Response" style={{ marginBottom: 0 }}>
                  <Select
                    value={responseId ?? undefined}
                    placeholder="Chưa có lần chạy Response"
                    onChange={(v: string) => setParam('response', v)}
                    options={responseRuns.map((r) => ({ value: r.allocation_id, label: runLabel(r) }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} lg={8}>
                <Form.Item label="Phương án Uplift" style={{ marginBottom: 0 }}>
                  <Select
                    value={upliftId ?? undefined}
                    placeholder="Chưa có lần chạy Uplift"
                    onChange={(v: string) => setParam('uplift', v)}
                    options={upliftRuns.map((r) => ({ value: r.allocation_id, label: runLabel(r) }))}
                  />
                </Form.Item>
              </Col>
            </Row>
          </Form>
        </Card>

        {(batches.error !== null || runs.error !== null || details.error !== null) && (
          <ApiErrorAlert
            error={batches.error ?? runs.error ?? details.error}
            onRetry={() => {
              runs.reload();
              details.reload();
            }}
          />
        )}

        {missing && batchId && (
          <Card>
            <Empty
              description={
                responseRuns.length === 0 && upliftRuns.length === 0
                  ? 'Tập khách này chưa có lần chạy Response và Uplift nào.'
                  : responseRuns.length === 0
                    ? 'Tập khách này chưa có lần chạy Response.'
                    : 'Tập khách này chưa có lần chạy Uplift.'
              }
            >
              <Space>
                {responseRuns.length === 0 && (
                  <Button
                    type="primary"
                    icon={<PlayCircleOutlined />}
                    onClick={() => navigate(`/allocate?batch=${encodeURIComponent(batchId)}&method=response`)}
                  >
                    Chạy Response
                  </Button>
                )}
                {upliftRuns.length === 0 && (
                  <Button
                    type="primary"
                    icon={<PlayCircleOutlined />}
                    onClick={() => navigate(`/allocate?batch=${encodeURIComponent(batchId)}&method=uplift`)}
                  >
                    Chạy Uplift
                  </Button>
                )}
              </Space>
            </Empty>
          </Card>
        )}

        {details.loading && !details.data && responseId && upliftId && (
          <Card>
            <Skeleton active />
          </Card>
        )}

        {resp && upl && !compatible && (
          <Alert
            type="warning"
            showIcon
            message="Hai phương án không cùng điều kiện"
            description="Chọn cùng kịch bản, tập khách hàng, hạn mức và phiên bản mô hình để so sánh."
          />
        )}
        {resp && upl && joined && compatible && (
          <>
            {upl.selected_count < upl.k_effective && (
              <Alert
                type="info"
                showIcon
                message={`Uplift chọn ${fmtInt(upl.selected_count)} / ${fmtInt(upl.k_effective)} suất.`}
                description={`Vượt số khách đủ điều kiện: ${fmtInt(Math.max(0, upl.k_effective - upl.eligible_customers))}; thiếu khách có uplift dương: ${fmtInt(Math.max(0, Math.min(upl.k_effective, upl.eligible_customers) - upl.selected_count))}.`}
              />
            )}

            <Row gutter={[16, 16]}>
              <Col xs={12} lg={6}>
                <CountBlock group="both" value={joined.both} note="Có trong cả hai danh sách" />
              </Col>
              <Col xs={12} lg={6}>
                <CountBlock
                  group="response"
                  value={joined.onlyResponse}
                  note={`Trong ${fmtInt(resp.selected_count)} khách Response chọn`}
                />
              </Col>
              <Col xs={12} lg={6}>
                <CountBlock
                  group="uplift"
                  value={joined.onlyUplift}
                  note={`Trong ${fmtInt(upl.selected_count)} khách Uplift chọn`}
                />
              </Col>
              <Col xs={12} lg={6}>
                <CountBlock group="none" value={joined.none} note="Khách đủ điều kiện còn lại" />
              </Col>
            </Row>

            <Card title="Đặc điểm dự đoán của nhóm được chọn">
              <Table
                pagination={false}
                rowKey="method"
                dataSource={[
                  { method: 'Response', points: joined.points.filter((p) => p.responseRank !== null) },
                  { method: 'Uplift', points: joined.points.filter((p) => p.upliftRank !== null) },
                ].map((g) => ({
                  method: g.method,
                  n: g.points.length,
                  p0: g.points.length ? g.points.reduce((s, p) => s + p.x, 0) / g.points.length : null,
                  p1: g.points.length ? g.points.reduce((s, p) => s + p.y, 0) / g.points.length : null,
                  delta: g.points.length ? g.points.reduce((s, p) => s + p.y - p.x, 0) / g.points.length : null,
                }))}
                columns={[
                  { title: 'Phương pháp', dataIndex: 'method' },
                  { title: 'Khách có điểm', dataIndex: 'n' },
                  { title: 'Không ưu đãi (TB)', dataIndex: 'p0', render: (v: number | null) => fmtRatioPct(v) },
                  { title: 'Có ưu đãi (TB)', dataIndex: 'p1', render: (v: number | null) => fmtRatioPct(v) },
                  {
                    title: 'Uplift TB',
                    dataIndex: 'delta',
                    render: (v: number | null) => (v === null ? '—' : `${fmtNum(v * 100, 2)} điểm %`),
                  },
                ]}
                scroll={{ x: 650 }}
              />
              <p className="hint">
                Hai nhóm dùng cùng xác suất từ mô hình Uplift đã chọn; không phải tỷ lệ mua hàng quan sát được. Trùng
                lặp trên hợp hai danh sách:{' '}
                {fmtRatioPct(joined.both / (joined.both + joined.onlyResponse + joined.onlyUplift) || 0)}.
              </p>
            </Card>
            <ChartCard
              title={
                <Space size={8} wrap>
                  <span>Phân bố xác suất mua dự đoán</span>
                  <Tag>Minh họa dựa trên dự đoán</Tag>
                  {(resp.mock_model || upl.mock_model) && <Tag color="orange">MOCK</Tag>}
                </Space>
              }
              chart={<CompareScatter points={joined.points} />}
              table={
                <Table<ComparePoint>
                  rowKey="customer_id"
                  size="small"
                  columns={tableColumns}
                  dataSource={joined.points}
                  pagination={{ pageSize: 15 }}
                />
              }
              caption={
                <Typography.Paragraph type="secondary" style={{ marginBottom: 0 }}>
                  <ul style={{ margin: '4px 0 0', paddingLeft: 18 }}>
                    <li>
                      Mỗi chấm là một khách đủ điều kiện có đủ hai xác suất dự đoán. Trục ngang là xác suất mua nếu không can thiệp,
                      trục dọc là xác suất mua nếu can thiệp; cả hai lấy từ lần chạy Uplift.
                    </li>
                    {logScale && (
                      <li>
                        Hai trục dùng thang log (mỗi vạch gấp 10 lần) vì phần lớn khách có xác suất mua rất nhỏ. Trên
                        thang log, khoảng cách tới đường chéo thể hiện tỷ lệ tăng; mức tăng tuyệt đối (uplift) xem trong
                        tooltip hoặc tab Bảng.
                      </li>
                    )}
                    <li>
                      Chấm phía trên đường chéo có uplift dự đoán dương; chấm trên đường chéo có uplift bằng 0. Trên thang tuyến tính, khoảng cách theo trục dọc
                      biểu thị mức tăng.
                    </li>
                    <li>Response ưu tiên xác suất mua cao; Uplift ưu tiên chênh lệch xác suất cao.</li>
                    <li>Đây là minh họa dựa trên dự đoán của mô hình, không phải kết quả mua hàng thật.</li>
                  </ul>
                </Typography.Paragraph>
              }
            />
          </>
        )}
      </div>
    </>
  );
}
