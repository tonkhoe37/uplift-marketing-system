import { Button, Card, Col, Row, Skeleton, Space, Statistic, Steps, Table, Tag } from 'antd';
import { useNavigate } from 'react-router-dom';
import { api } from '../api/endpoints';
import { ApiErrorAlert } from '../components/ApiErrorAlert';
import { PageHead } from '../components/PageHead';
import { MethodTag } from '../components/MethodTag';
import { IncrementalChart } from '../components/charts/EvaluationCharts';
import { useAsync } from '../hooks/useAsync';
import { fmtDateTime, fmtInt, fmtNum, fmtRange, fmtSigned } from '../lib/format';
import type { EvaluationReport } from '../api/types';
import { STATUS_LABEL, methodLabel } from '../lib/labels';
import { useConfig } from '../context/ConfigContext';
import { deltaEvidence } from '../lib/evaluationDisplay';
/** Các điểm chính lấy nguyên từ báo cáo đánh giá (không tính lại): chỉ trình bày các chỉ số tổng quan; kết luận theo protocol ở trang đánh giá kỹ thuật. */
function KeyFindings({ r }: { r: EvaluationReport }) {
  const k = r.k_primary_pct;
  const variant = r.segment_profile?.uplift_variant;
  const at = (m: string, v?: string | null) =>
    r.results.find((x) => x.target_k_pct === k && x.method === m && (v === undefined || x.variant === v));
  const up = at('uplift', variant) ?? at('uplift');
  const resp = at('response');
  const rnd = at('random');
  const g = (key: string) => r.segment_profile?.groups.find((x) => x.key === key);
  const gu = g('uplift');
  const gr = g('response');
  const pp = (v: number | null | undefined) =>
    v === null || v === undefined ? '—' : `${fmtSigned(v * 100, 1)} điểm %`;
  if (!up || !resp || !rnd) return null;
  return (
    <Row gutter={[16, 16]} style={{ marginTop: 12 }}>
      <Col xs={24} md={8}>
        <Card size="small">
          <Statistic
            groupSeparator="."
            decimalSeparator=","
            title={`Khách mua tăng thêm ước tính tại K = ${fmtNum(k)}%`}
            value={fmtNum(up.incremental_conversions_at_k, 0)}
          />
          <div className="hint">{methodLabel(up.method, up.variant)} · Response {fmtNum(resp.incremental_conversions_at_k, 0)} · Random {fmtNum(rnd.incremental_conversions_at_k, 0)}</div>
        </Card>
      </Col>
      <Col xs={24} md={8}>
        <Card size="small">
          <Statistic
            title="Chênh lệch ước tính so với Random"
            value={fmtSigned(up.delta_vs_random?.value, 0)}
          />
          <div className="hint">CI 95% [{fmtRange(up.delta_vs_random?.ci95_lower, up.delta_vs_random?.ci95_upper, 0)}]</div>
          <div className="hint">{deltaEvidence(up.delta_vs_random)}</div>
        </Card>
      </Col>
      <Col xs={24} md={8}>
        <Card size="small">
          <Statistic title="Chênh lệch ước tính so với Response" value={fmtSigned(up.delta_vs_response?.value, 1)} />
          <div className="hint">CI 95% [{fmtRange(up.delta_vs_response?.ci95_lower, up.delta_vs_response?.ci95_upper, 1)}]</div>
          <div className="hint">{deltaEvidence(up.delta_vs_response)}</div>
        </Card>
      </Col>
      {gu && gr && (
        <Col xs={24} md={8}>
          <Card size="small">
            <Statistic
              title="Chênh lệch tỷ lệ mua ở nhóm được chọn"
              value={pp(gu.observed_uplift)}
            />
            <div className="hint">Uplift chọn · Response chọn {pp(gr.observed_uplift)}</div>
          </Card>
        </Col>
      )}
    </Row>
  );
}

export function OverviewPage() {
  const navigate = useNavigate();
  const { config } = useConfig();
  const data = useAsync(async () => {
    const [b, c, a] = await Promise.all([api.listBatches(), api.listCampaigns(), api.listAllocations()]);
    return { b: b.items, c: c.items, a: a.items };
  }, []);
  const evaluation = useAsync(() => api.getEvaluation(), []);
  const health = useAsync(() => api.health(), []);
  const d = data.data;
  const r = evaluation.data;
  const flow = [
    { title: 'Nhập dữ liệu', path: '/batches' },
    { title: 'Thiết lập hạn mức', path: '/campaigns' },
    { title: 'Phân bổ', path: '/allocate' },
    { title: 'Xem kết quả', path: '/history' },
  ];
  return (
    <>
      <PageHead
        title="Tổng quan phân bổ ưu đãi"
        description="Hỗ trợ xác định hạn mức và lựa chọn khách hàng theo tác động dự đoán của ưu đãi."
        extra={
          <Button type="primary" onClick={() => navigate('/allocate')}>
            Phân bổ mới
          </Button>
        }
      />
      <div className="section-gap">
        <Card title="Hỗ trợ ra quyết định">
          <Row gutter={[16, 16]}>
            <Col xs={24} md={12}><Card size="small" title="Chưa xác định hạn mức"><p>Phân tích chi phí và lợi nhuận giả định từ dữ liệu thực nghiệm X5.</p><Button type="primary" onClick={() => navigate('/budget')}>Tối ưu ngân sách</Button></Card></Col>
            <Col xs={24} md={12}><Card size="small" title="Đã xác định hạn mức"><p>Chọn khách hàng bằng Random, Response hoặc Uplift trên dữ liệu đầu vào.</p><Button onClick={() => navigate('/allocate')}>Phân bổ ưu đãi</Button></Card></Col>
          </Row>
          <div className="hint">
            Ngân sách là phân tích kinh tế tham chiếu trên dữ liệu nghiên cứu; phân bổ sử dụng điểm dự đoán của tập
            khách hàng đầu vào.
          </div>
        </Card>
        <Card
          title="Bắt đầu phân bổ"
          extra={
            health.data && (
              <Tag color={health.data.model_service.ready && health.data.database !== 'error' ? 'green' : 'orange'}>
                {health.data.model_service.ready && health.data.database !== 'error'
                  ? 'Hệ thống sẵn sàng'
                  : 'Kiểm tra kết nối hệ thống'}
              </Tag>
            )
          }
        >
          <Steps
            responsive
            current={!d?.b.length ? 0 : !d.c.length ? 1 : !d.a.length ? 2 : 3}
            onChange={(i) => navigate(flow[i].path)}
            items={flow.map((x) => ({ title: x.title }))}
          />
        </Card>
        <Card
          title="Kết quả nghiên cứu"
          extra={<Button onClick={() => navigate('/evaluation')}>Xem đánh giá chi tiết</Button>}
        >
          {evaluation.error !== null && <ApiErrorAlert error={evaluation.error} onRetry={evaluation.reload} />}
          {evaluation.loading && !r && <Skeleton active />}
          {r?.evaluation_status === 'completed' ? (
            <>
              <Space wrap>
                <Tag>{r.dataset.name}</Tag>
                <Tag>
                  {r.evaluation_split === 'validation' ? 'Tập validation' : r.evaluation_split === 'test' ? 'Tập kiểm thử' : 'Tập đánh giá chưa xác định'}
                </Tag>
                {r.mock && <Tag color="orange">MOCK — dữ liệu giả lập</Tag>}
              </Space>
              <Row gutter={[16, 12]} style={{ marginTop: 16, marginBottom: 12 }}>
                <Col xs={24} md={8}><Statistic title="Khách hàng trong tập đánh giá" value={fmtInt(r.n_evaluated)} /></Col>
                <Col xs={24} md={8}><Statistic title="Hạn mức nghiên cứu chính" value={r.k_primary_pct == null ? '—' : `${fmtNum(r.k_primary_pct)}%`} /></Col>
                {config?.model_version && config.model_version === r.model_version && config.mock_model === r.mock && (
                  <Col xs={24} md={8}><Statistic title="Đặc trưng đầu vào của mô hình" value={config.features.length} /></Col>
                )}
              </Row>
              <KeyFindings r={r} />
              <IncrementalChart
                rows={r.results.filter((x) => x.target_k_pct === r.k_primary_pct)}
                kGrid={r.k_primary_pct === null ? [] : [r.k_primary_pct]}
              />
              <div className="hint">Các giá trị là ước lượng trên dữ liệu nghiên cứu, không phải kết quả phân bổ mới. Xem kiểm chứng thống kê tại Đánh giá mô hình.</div>
            </>
          ) : (
            !evaluation.loading && <div className="hint">Chưa có báo cáo đánh giá hoàn tất.</div>
          )}
        </Card>
        <Row gutter={[16, 16]}>
          {[
            ['Tập khách hàng', d?.b.length],
            ['Kịch bản', d?.c.length],
            ['Lần phân bổ', d?.a.length],
            ['Đã phê duyệt', d?.a.filter((x) => x.status === 'approved').length],
          ].map(([label, value]) => (
            <Col xs={12} lg={6} key={label}>
              <Card>
                <Statistic groupSeparator="." decimalSeparator="," title={label} value={value ?? '—'} />
              </Card>
            </Col>
          ))}
        </Row>
        {data.error !== null && <ApiErrorAlert error={data.error} onRetry={data.reload} />}
        <Card title="Phân bổ gần đây" extra={<Button onClick={() => navigate('/history')}>Xem lịch sử</Button>}>
          <Table
            rowKey="allocation_id"
            dataSource={d?.a.slice(0, 5) ?? []}
            loading={data.loading}
            pagination={false}
            scroll={{ x: 650 }}
            columns={[
              { title: 'Thời gian', dataIndex: 'created_at', render: fmtDateTime },
              { title: 'Phương pháp', render: (_, a) => <MethodTag method={a.method} variant={a.variant} /> },
              {
                title: 'Đã chọn / Hạn mức',
                render: (_, a) => `${fmtInt(a.selected_count)} / ${fmtInt(a.k_effective)}`,
              },
              { title: 'Trạng thái', render: (_, a) => STATUS_LABEL[a.status] },
              {
                title: '',
                render: (_, a) => (
                  <Button type="link" onClick={() => navigate(`/allocations/${a.allocation_id}`)}>
                    Chi tiết
                  </Button>
                ),
              },
            ]}
          />
        </Card>
      </div>
    </>
  );
}
