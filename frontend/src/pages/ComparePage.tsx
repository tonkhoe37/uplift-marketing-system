import { PlayCircleOutlined } from '@ant-design/icons';
import { Alert, Button, Card, Col, Empty, Form, Row, Select, Skeleton, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/endpoints';
import type { Allocation, AllocationSummary } from '../api/types';
import { ApiErrorAlert } from '../components/ApiErrorAlert';
import { ChartCard } from '../components/ChartCard';
import { CompareScatter, GROUP_META, type CompareGroup, type ComparePoint } from '../components/charts/CompareScatter';
import { Score } from '../components/Num';
import { PageHead } from '../components/PageHead';
import { useAsync } from '../hooks/useAsync';
import { fmtDateTime, fmtInt } from '../lib/format';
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
  const none = points.filter((p) => p.group === 'none').length;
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
  const batches = useAsync(() => api.listBatches(), []);
  const batchId = params.get('batch') ?? batches.data?.items[0]?.batch_id ?? null;
  const runs = useAsync(
    () => (batchId ? api.listAllocations({ batch_id: batchId }) : Promise.resolve({ items: [] as AllocationSummary[] })),
    [batchId],
  );
  const responseRuns = useMemo(() => (runs.data?.items ?? []).filter((r) => r.method === 'response'), [runs.data]);
  const upliftRuns = useMemo(() => (runs.data?.items ?? []).filter((r) => r.method === 'uplift'), [runs.data]);

  const pick = (key: string, list: AllocationSummary[]) => {
    const fromUrl = params.get(key);
    return list.some((r) => r.allocation_id === fromUrl) ? (fromUrl as string) : list[0]?.allocation_id ?? null;
  };
  const responseId = pick('response', responseRuns);
  const upliftId = pick('uplift', upliftRuns);

  const details = useAsync(async () => {
    if (!responseId || !upliftId) return null;
    const [resp, upl] = await Promise.all([api.getAllocation(responseId), api.getAllocation(upliftId)]);
    return { resp, upl };
  }, [responseId, upliftId]);

  const joined = useMemo(() => (details.data ? joinRuns(details.data.resp, details.data.upl) : null), [details.data]);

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
    { title: 'customer_id', dataIndex: 'customer_id', render: (v: string) => <span style={{ whiteSpace: 'pre' }}>{v}</span> },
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
    { title: 'p_control', dataIndex: 'x', align: 'right', render: (v: number) => <Score value={v} />, sorter: (a, b) => a.x - b.x },
    { title: 'p_treated', dataIndex: 'y', align: 'right', render: (v: number) => <Score value={v} />, sorter: (a, b) => a.y - b.y },
    {
      title: 'Uplift dự đoán',
      dataIndex: 'score',
      align: 'right',
      render: (v: number | null) => <Score value={v} />,
      sorter: (a, b) => (a.score ?? 0) - (b.score ?? 0),
    },
    { title: 'Hạng Response', dataIndex: 'responseRank', align: 'right', render: (v: number | null) => v ?? '—' },
    { title: 'Hạng Uplift', dataIndex: 'upliftRank', align: 'right', render: (v: number | null) => v ?? '—' },
  ];

  const resp = details.data?.resp;
  const upl = details.data?.upl;
  const missing = runs.data && (responseRuns.length === 0 || upliftRuns.length === 0);

  return (
    <>
      <PageHead
        title="So sánh Response và Uplift"
        description="Chọn một lần chạy Response và một lần chạy Uplift trên cùng tập khách để xem hai phương pháp chọn những ai."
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
                <Form.Item label="Lần chạy Response" style={{ marginBottom: 0 }}>
                  <Select
                    value={responseId ?? undefined}
                    placeholder="Chưa có lần chạy Response"
                    onChange={(v: string) => setParam('response', v)}
                    options={responseRuns.map((r) => ({ value: r.allocation_id, label: runLabel(r) }))}
                  />
                </Form.Item>
              </Col>
              <Col xs={24} lg={8}>
                <Form.Item label="Lần chạy Uplift" style={{ marginBottom: 0 }}>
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
          <ApiErrorAlert error={batches.error ?? runs.error ?? details.error} onRetry={() => { runs.reload(); details.reload(); }} />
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
                  <Button type="primary" icon={<PlayCircleOutlined />} onClick={() => navigate(`/allocate?batch=${encodeURIComponent(batchId)}&method=response`)}>
                    Chạy Response
                  </Button>
                )}
                {upliftRuns.length === 0 && (
                  <Button type="primary" icon={<PlayCircleOutlined />} onClick={() => navigate(`/allocate?batch=${encodeURIComponent(batchId)}&method=uplift`)}>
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

        {resp && upl && joined && (
          <>
            {resp.k_effective !== upl.k_effective && (
              <Alert
                type="warning"
                showIcon
                message={`Hai lần chạy dùng K khác nhau (Response: ${fmtInt(resp.k_effective)}, Uplift: ${fmtInt(upl.k_effective)})`}
                description="Nên so sánh hai lần chạy có cùng K để công bằng."
              />
            )}
            {resp.model_version !== upl.model_version && (
              <Alert type="warning" showIcon message="Hai lần chạy dùng phiên bản model khác nhau." />
            )}
            {upl.selected_count < upl.k_effective && (
              <Alert
                type="info"
                showIcon
                message={`Uplift chỉ chọn ${fmtInt(upl.selected_count)} / ${fmtInt(upl.k_effective)} suất vì chỉ tặng cho khách có uplift dự đoán > 0.`}
              />
            )}

            <Row gutter={[16, 16]}>
              <Col xs={12} lg={6}>
                <CountBlock group="both" value={joined.both} note="Có trong cả hai danh sách" />
              </Col>
              <Col xs={12} lg={6}>
                <CountBlock group="response" value={joined.onlyResponse} note={`Trong ${fmtInt(resp.selected_count)} khách Response chọn`} />
              </Col>
              <Col xs={12} lg={6}>
                <CountBlock group="uplift" value={joined.onlyUplift} note={`Trong ${fmtInt(upl.selected_count)} khách Uplift chọn`} />
              </Col>
              <Col xs={12} lg={6}>
                <CountBlock group="none" value={joined.none} note="Khách đủ điều kiện còn lại" />
              </Col>
            </Row>

            <ChartCard
              title={
                <Space size={8} wrap>
                  <span>Ai được chọn?</span>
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
                      Mỗi chấm là một khách đủ điều kiện. Trục ngang là khả năng mua nếu không được tặng (p_control), trục dọc là khả
                      năng mua nếu được tặng (p_treated); cả hai lấy từ lần chạy Uplift.
                    </li>
                    <li>Chấm nằm trên đường chéo là người tăng khả năng mua nhờ ưu đãi; càng xa phía trên đường chéo thì tăng càng nhiều.</li>
                    <li>
                      Response thường chọn người ở góc trên bên phải, tức người vốn đã định mua. Uplift chọn người nằm xa phía trên
                      đường chéo nhất.
                    </li>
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
