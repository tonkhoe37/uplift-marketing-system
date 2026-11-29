import {
  Alert,
  Button,
  Card,
  Col,
  Collapse,
  Descriptions,
  Empty,
  InputNumber,
  Radio,
  Row,
  Select,
  Skeleton,
  Space,
  Table,
  Tag,
  Typography,
} from 'antd';
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Legend,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../api/endpoints';
import type { BudgetPolicyCurve } from '../api/types';
import { ApiErrorAlert } from '../components/ApiErrorAlert';
import { ChartCard } from '../components/ChartCard';
import { PageHead } from '../components/PageHead';
import { ProfitWaterfall } from '../components/ProfitWaterfall';
import { useAsync } from '../hooks/useAsync';
import { useConfig } from '../context/ConfigContext';
import {
  chooseIndexOneSE,
  CI_Z,
  deltaVsResponse,
  findPolicy,
  indexForTarget,
  indexWithinBudget,
  isUpliftKey,
  policyKeys,
  profitSeries,
  spendOf,
  type BudgetParams,
  type ProfitPoint,
} from '../lib/budget';
import { INK, methodColor } from '../lib/colors';
import { fmtInt, fmtNum, fmtPct } from '../lib/format';
import { methodLabel } from '../lib/labels';

type Mode = 'profit' | 'budget' | 'target';
function money(v: number): string {
  if (!Number.isFinite(v)) return '—';
  return Math.abs(v) >= 1e9
    ? `${fmtNum(v / 1e9, 2)} tỷ đ`
    : Math.abs(v) >= 1e6
      ? `${fmtNum(v / 1e6, 2)} triệu đ`
      : `${fmtInt(v)} đ`;
}
const ci = (p: ProfitPoint) =>
  Number.isFinite(p.sd) ? `[${money(p.profit - CI_Z * p.sd)}; ${money(p.profit + CI_Z * p.sd)}]` : 'Chưa có CI phù hợp';
const label = (k: string) =>
  isUpliftKey(k) ? methodLabel('uplift', k) : methodLabel(k as 'random' | 'response', null);
const color = (k: string) =>
  isUpliftKey(k) ? methodColor('uplift', k) : methodColor(k as 'random' | 'response', null);
const validCurve = (c: BudgetPolicyCurve | undefined, n: number): c is BudgetPolicyCurve =>
  !!c &&
  [
    c.n_offers,
    c.incremental,
    c.treated_purchases,
    c.var_incremental,
    c.var_treated_purchases,
    c.cov_incremental_purchases,
    c.var_offers,
    c.cov_incremental_offers,
    c.cov_purchases_offers,
  ].every((a) => Array.isArray(a) && a.length === n && a.every(Number.isFinite));
const validNumber = (v: number | null, min = 0) => Math.max(min, Number.isFinite(v) ? Math.round(v!) : min);

export function BudgetPage() {
  const navigate = useNavigate();
  const { config } = useConfig();
  const report = useAsync(() => api.getEvaluation(), []);
  const r = report.data,
    curves = r?.budget_curves;
  const [mode, setMode] = useState<Mode>('profit');
  const [margin, setMargin] = useState(150000);
  const [contactCost, setContactCost] = useState(1000);
  const [discount, setDiscount] = useState(10000);
  const [budget, setBudget] = useState(50000000);
  const [target, setTarget] = useState(400);
  const [population, setPopulation] = useState<number | null>(null);
  const [focus, setFocus] = useState<string | null>(null);
  const calc = useMemo(() => {
    const test = curves?.splits?.test;
    if (!curves || !test || !Number.isFinite(test.n) || test.n <= 0 || curves.variance_version !== 2) return null;
    const grid = curves.grid_pct;
    if (!Array.isArray(grid) || !Array.isArray(test.policies)) return null;
    const keys = policyKeys(curves);
    if (
      !grid.length ||
      grid.some((v, i) => !Number.isFinite(v) || v < 0 || v > 100 || (i > 0 && v <= grid[i - 1])) ||
      grid[0] !== 0 ||
      !keys.length ||
      !keys.every((k) => validCurve(findPolicy(test, k), grid.length))
    )
      return null;
    const val = curves.splits.validation;
    const hasValidation = !!val && Array.isArray(val.policies) && Number.isFinite(val.n) && val.n > 0 && keys.every((k) => validCurve(findPolicy(val, k), grid.length));
    const nApply = population ?? test.n;
    const pTest: BudgetParams = { margin, contactCost, discount, scale: nApply / test.n };
    const pVal: BudgetParams = { ...pTest, scale: hasValidation && val ? nApply / val.n : 1 };
    const series = Object.fromEntries(
      keys.map((k) => [
        k,
        {
          test: profitSeries(findPolicy(test, k)!, grid, pTest),
          val: hasValidation ? profitSeries(findPolicy(val, k)!, grid, pVal) : [],
        },
      ]),
    );
    const choice = Object.fromEntries(
      keys.map((k) => {
        const v = series[k].val;
        return [
          k,
          !hasValidation
            ? -1
            : mode === 'budget'
              ? indexWithinBudget(v, pVal, budget)
              : mode === 'target'
                ? indexForTarget(v, target)
                : chooseIndexOneSE(v),
        ];
      }),
    );
    const active =
      focus && keys.includes(focus)
        ? focus
        : keys.includes(curves.uplift_default_variant)
          ? curves.uplift_default_variant
          : keys[0];
    const ix = choice[active];
    const a = ix >= 0 ? series[active].test[ix] : null;
    const v = ix >= 0 ? series[active].val[ix] : null;
    const response = findPolicy(test, 'response');
    const delta =
      active !== 'response' && response && ix >= 0
        ? deltaVsResponse(findPolicy(test, active)!, response, grid, pTest, ix)
        : null;
    const chart = grid.map((pct, i) => {
      const row: Record<string, number | number[]> = { pct };
      keys.forEach((k) => {
        row[k] = series[k].test[i].profit;
      });
      const s = series[active].test[i];
      row.band = [s.profit - CI_Z * s.sd, s.profit + CI_Z * s.sd];
      return row;
    });
    return {
      grid,
      keys,
      series,
      choice,
      active,
      ix,
      a,
      v,
      delta,
      chart,
      nApply,
      test,
      val,
      hasValidation,
      pTest,
      pVal,
    };
  }, [curves, mode, margin, contactCost, discount, budget, target, population, focus]);
  const head = (
    <PageHead
      title="Tối ưu ngân sách ưu đãi"
      description="Đề xuất hạn mức tham chiếu từ thí nghiệm X5, không tính riêng cho tập khách vừa nhập."
      extra={r?.mock ? <Tag color="orange">MOCK — dữ liệu giả lập</Tag> : undefined}
    />
  );
  if (report.error !== null)
    return (
      <>
        {head}
        <ApiErrorAlert error={report.error} onRetry={report.reload} />
      </>
    );
  if (report.loading && !r)
    return (
      <>
        {head}
        <Skeleton active />
      </>
    );
  if (!calc)
    return (
      <>
        {head}
        <Card>
          <Empty
            description={
              curves
                ? 'Báo cáo ngân sách chưa tương thích hoặc thiếu dữ liệu phương sai. Cần cập nhật báo cáo phân tích.'
                : 'Chưa có báo cáo phân tích ngân sách.'
            }
          />
        </Card>
      </>
    );
  const { grid, keys, series, choice, active, ix, a, v, delta, chart, nApply, test, val, hasValidation, pTest, pVal } =
    calc;
  const versionMismatch = !!(r?.model_version && config?.model_version && r.model_version !== config.model_version);
  const canTransfer = !!(r?.model_version && config?.model_version && !versionMismatch && !r.mock && !config.mock_model);
  const fields = [
    { name: 'Lợi nhuận đóng góp trước giảm giá / khách mua', value: margin, set: setMargin },
    { name: 'Chi phí liên lạc / khách', value: contactCost, set: setContactCost },
    { name: 'Chi phí giảm giá bình quân giả định / khách mua được can thiệp', value: discount, set: setDiscount },
  ];
  const outcome = !hasValidation
    ? 'Không đủ dữ liệu validation để đề xuất hạn mức. Chỉ xem kết quả test mang tính khám phá.'
    : !a
      ? 'Không tìm thấy mức phân bổ đạt mục tiêu trên validation.'
      : ix === 0
        ? mode === 'profit'
          ? 'Không phân bổ theo quy tắc lựa chọn một sai số chuẩn.'
          : mode === 'budget'
            ? 'Không có mức phân bổ dương phù hợp ngân sách ước tính.'
            : 'Mục tiêu không yêu cầu phân bổ.'
        : `Hạn mức tham chiếu: ${fmtPct(a.pct, 0)} · ${label(active)}`;
  const compare = keys.map((k) => ({
    key: k,
    p: choice[k] >= 0 ? series[k].test[choice[k]] : null,
    v: choice[k] >= 0 ? series[k].val[choice[k]] : null,
  }));
  const rows = grid.map((pct, i) => ({ pct, i }));
  return (
    <>
      {head}
      <div className="section-gap">
        <Alert
          showIcon
          type="info"
          message="Phân tích kinh tế mở rộng, không phải lợi nhuận thực tế"
          description="X5 ghi nhận khách có mua hay không và việc được chỉ định can thiệp; không đo số đơn hay việc sử dụng mã giảm giá. Thay đổi chi phí không làm thay đổi tác động ưu đãi đã đo. Đây là phân tích bổ sung sau đánh giá chính thức."
        />
        {r?.mock && (
          <Alert
            type="warning"
            showIcon
            message="Dữ liệu ngân sách MOCK độc lập, sinh tổng hợp để thử giao diện; không phải dữ liệu X5 hoặc các số liệu đánh giá khác."
          />
        )}
        {versionMismatch && <Alert type="warning" showIcon message="Báo cáo ngân sách và mô hình đang phục vụ khác phiên bản. Chỉ xem tham khảo; không chuyển hạn mức sang kịch bản." />}
        <Card title="Mục tiêu phân bổ">
          <Radio.Group value={mode} onChange={(e) => setMode(e.target.value)}>
            <Space wrap>
              <Radio value="profit">Tối đa hóa lợi nhuận tăng thêm</Radio>
              <Radio value="budget">Theo ngân sách cho trước</Radio>
              <Radio value="target">Theo mục tiêu tăng khách mua</Radio>
            </Space>
          </Radio.Group>
        </Card>
        <Row gutter={[16, 16]}>
          <Col xs={24} xl={9}>
            <Card title="Giả định kinh tế" style={{ height: '100%' }}>
              <Space direction="vertical" style={{ width: '100%' }} size={14}>
                {fields.map((f) => (
                  <div key={f.name}>
                    <div>{f.name}</div>
                    <InputNumber
                      min={0}
                      precision={0}
                      value={f.value}
                      onChange={(v) => f.set(validNumber(v))}
                      addonAfter="đ"
                      style={{ width: '100%' }}
                      formatter={(v) => (v === undefined || v === null || `${v}` === '' ? '' : Number(v).toLocaleString('vi-VN'))}
                      parser={(v) => Number((v ?? '').replace(/\D/g, ''))}
                    />
                  </div>
                ))}
                <div>
                  Quy mô áp dụng giả định
                  <InputNumber
                    min={1}
                    precision={0}
                    value={nApply}
                    onChange={(v) => setPopulation(v === null ? null : validNumber(v, 1))}
                    style={{ width: '100%' }}
                    formatter={(v) => (v === undefined || v === null || `${v}` === '' ? '' : Number(v).toLocaleString('vi-VN'))}
                    parser={(v) => Number((v ?? '').replace(/\D/g, ''))}
                  />
                  <Typography.Text type="secondary">
                    Ngoại suy tuyến tính từ tập đo; số suất làm tròn chỉ để trình bày.
                  </Typography.Text>
                </div>
                {mode === 'budget' && (
                  <div>
                    Ngân sách tối đa
                    <InputNumber
                      min={0}
                      precision={0}
                      value={budget}
                      onChange={(v) => setBudget(validNumber(v))}
                      addonAfter="đ"
                      style={{ width: '100%' }}
                      formatter={(v) => (v === undefined || v === null || `${v}` === '' ? '' : Number(v).toLocaleString('vi-VN'))}
                      parser={(v) => Number((v ?? '').replace(/\D/g, ''))}
                    />
                  </div>
                )}
                {mode === 'target' && (
                  <div>
                    Mục tiêu số khách mua tăng thêm
                    <InputNumber
                      min={1}
                      precision={0}
                      value={target}
                      onChange={(v) => setTarget(validNumber(v, 1))}
                      style={{ width: '100%' }}
                      formatter={(v) => (v === undefined || v === null || `${v}` === '' ? '' : Number(v).toLocaleString('vi-VN'))}
                      parser={(v) => Number((v ?? '').replace(/\D/g, ''))}
                    />
                  </div>
                )}
              </Space>
            </Card>
          </Col>
          <Col xs={24} xl={15}>
            <Card
              title="Phương án tham chiếu"
              extra={
                <Select
                  value={active}
                  onChange={setFocus}
                  options={keys.map((k) => ({ value: k, label: label(k) }))}
                  style={{ minWidth: 150 }}
                />
              }
              style={{ height: '100%' }}
            >
              <Alert showIcon type={!hasValidation || !a ? 'warning' : 'info'} message={outcome} />
              {a && v && (
                <>
                  <Row gutter={[12, 12]} style={{ margin: '16px 0' }}>
                    {[
                      { t: 'Hạn mức mục tiêu đề xuất', x: fmtPct(a.pct, 0) },
                      { t: 'Số suất dự kiến', x: fmtInt(a.offers) },
                      { t: 'Tỷ lệ dự kiến được chọn', x: fmtPct((100 * a.offers) / nApply) },
                      { t: 'Tổng chi phí ước tính', x: money(spendOf(a, pTest)) },
                      { t: 'Lợi nhuận tăng thêm ròng', x: money(a.profit) },
                      { t: 'Khách mua tăng thêm ước tính', x: fmtNum(a.incremental, 1) },
                    ].map((q) => (
                      <Col xs={12} key={q.t}>
                        <Typography.Text type="secondary">{q.t}</Typography.Text>
                        <div className="num" style={{ fontSize: 23, fontWeight: 600 }}>
                          {q.x}
                        </div>
                      </Col>
                    ))}
                  </Row>
                  <Typography.Paragraph>
                    CI 95% lợi nhuận (xấp xỉ chuẩn): {ci(a)}.{' '}
                    {a.profit - CI_Z * a.sd > 0
                      ? 'Khoảng tin cậy nằm trên 0.'
                      : a.profit + CI_Z * a.sd < 0
                        ? 'Khoảng tin cậy nằm dưới 0.'
                        : 'Khoảng tin cậy chứa 0.'}
                  </Typography.Paragraph>
                  <Typography.Paragraph type="secondary">Các số tiền và số khách dưới đây được quy đổi về {fmtInt(nApply)} khách áp dụng giả định; kích thước tập nguồn không phải quy mô tính tiền.</Typography.Paragraph>
                  <Descriptions
                    bordered
                    size="small"
                    column={2}
                    items={[
                      { key: 'vh', label: `Lợi nhuận từ validation (${fmtInt(val?.n)} khách nguồn)`, children: money(v.profit) },
                      { key: 'th', label: `Lợi nhuận từ test (${fmtInt(test.n)} khách nguồn)`, children: money(a.profit) },
                      { key: 'vc', label: 'Chi phí ước tính — validation', children: money(spendOf(v, pVal)) },
                      { key: 'tc', label: 'Chi phí ước tính — test', children: money(spendOf(a, pTest)) },
                      { key: 'vi', label: 'Khách mua tăng thêm — validation', children: fmtNum(v.incremental, 1) },
                      { key: 'ti', label: 'Khách mua tăng thêm — test', children: fmtNum(a.incremental, 1) },
                    ]}
                  />
                  {mode === 'budget' && spendOf(a, pTest) > budget + 1e-9 && (
                    <Alert
                      style={{ marginTop: 12 }}
                      type="warning"
                      showIcon
                      message={`Chi phí quy đổi từ test vượt ngân sách ${money(spendOf(a, pTest) - budget)}.`}
                    />
                  )}
                  {mode === 'target' && a.incremental < target && (
                    <Alert
                      style={{ marginTop: 12 }}
                      type="warning"
                      showIcon
                      message={`Ước lượng quy đổi từ test còn thiếu ${fmtNum(target - a.incremental, 1)} khách mua so với mục tiêu.`}
                    />
                  )}
                  {ix > 0 && a.offers > 0 && !r?.mock && !canTransfer && (
                    <div className="hint">Chưa xác nhận được báo cáo và mô hình đang phục vụ cùng phiên bản; không chuyển hạn mức.</div>
                  )}
                  {ix > 0 && a.offers > 0 && canTransfer && (
                    <Button
                      style={{ marginTop: 12 }}
                      onClick={() => navigate(`/campaigns?reference_pct=${encodeURIComponent(a.pct)}&reference_method=${encodeURIComponent(active)}`)}
                    >
                      Sử dụng tỷ lệ tham chiếu
                    </Button>
                  )}
                </>
              )}
            </Card>
          </Col>
        </Row>
        <ChartCard
          title="Lợi nhuận theo hạn mức — ước tính từ test"
          chart={
            <ResponsiveContainer width="100%" height={350}>
              <ComposedChart data={chart} margin={{ top: 8, right: 24, bottom: 15, left: 16 }}>
                <CartesianGrid stroke={INK.grid} />
                <XAxis dataKey="pct" type="number" domain={[0, 100]} tickFormatter={(v) => `${v}%`} />
                <YAxis width={100} tickFormatter={money} />
                <Tooltip
                  formatter={(v: number | number[], name: string) => [
                    Array.isArray(v) ? v.map(money).join(' – ') : money(v),
                    name,
                  ]}
                  labelFormatter={(v) => `Hạn mức ${v}%`}
                />
                <Legend />
                <ReferenceLine y={0} stroke={INK.axis} />
                <Area
                  dataKey="band"
                  name={`CI 95% ${label(active)}`}
                  stroke="none"
                  fill={color(active)}
                  fillOpacity={0.12}
                  isAnimationActive={false}
                />
                {keys.map((k) => (
                  <Line key={k} dataKey={k} name={label(k)} stroke={color(k)} dot={false} isAnimationActive={false} />
                ))}
                {ix >= 0 && (
                  <ReferenceLine
                    x={grid[ix]}
                    stroke={color(active)}
                    strokeDasharray="4 4"
                    label="K chọn trên validation"
                  />
                )}
              </ComposedChart>
            </ResponsiveContainer>
          }
          table={
            <Table
              size="small"
              rowKey="pct"
              dataSource={rows}
              pagination={{ pageSize: 10 }}
              scroll={{ x: 700 }}
              columns={[
                { title: 'Hạn mức', dataIndex: 'pct', render: (v) => fmtPct(v, 0) },
                ...keys.map((k) => ({
                  title: label(k),
                  render: (_: unknown, row: { pct: number; i: number }) => (
                    <>
                      {money(series[k].test[row.i].profit)}
                      <br />
                      <Typography.Text type="secondary">{fmtInt(series[k].test[row.i].offers)} suất</Typography.Text>
                    </>
                  ),
                })),
              ]}
            />
          }
          caption="Vùng mờ: CI từng điểm K của phương pháp đang xem, không phải dải tin cậy đồng thời. Đường dọc: K chọn trên validation. Random là giá trị kỳ vọng, không phải một lần bốc ngẫu nhiên."
        />
        {hasValidation && (
          <Card title="So sánh phương án tại hạn mức riêng">
            <Table
              rowKey="key"
              dataSource={compare}
              pagination={false}
              scroll={{ x: 950 }}
              columns={[
                { title: 'Phương pháp', render: (_, row) => label(row.key) },
                { title: 'K chọn', render: (_, row) => (row.p ? fmtPct(row.p.pct, 0) : 'Không đạt') },
                { title: 'Số suất quy đổi', render: (_, row) => (row.p ? fmtInt(row.p.offers) : '—') },
                { title: 'Chi phí quy đổi', render: (_, row) => (row.p ? money(spendOf(row.p, pTest)) : '—') },
                {
                  title: 'Khách mua tăng thêm ước tính',
                  render: (_, row) => (row.p ? fmtNum(row.p.incremental, 1) : '—'),
                },
                {
                  title: 'Lợi nhuận quy đổi [CI 95%]',
                  render: (_, row) => (row.p ? `${money(row.p.profit)} ${ci(row.p)}` : '—'),
                },
                {
                  title: 'Mục tiêu trên test',
                  render: (_, row) =>
                    !row.p
                      ? '—'
                      : mode === 'budget'
                        ? spendOf(row.p, pTest) <= budget + 1e-9
                          ? 'Trong ngân sách ước tính'
                          : 'Vượt ngân sách ước tính'
                        : mode === 'target'
                          ? row.p.incremental >= target
                            ? 'Đạt ước tính'
                            : 'Chưa đạt ước tính'
                          : '—',
                },
              ]}
            />
            <div className="hint">
              Các kết quả từ test được quy đổi về cùng quy mô áp dụng. Mỗi phương pháp chọn K riêng trên validation; không suy ra ý nghĩa thống kê của chênh lệch giữa các K khác
              nhau từ CI riêng lẻ.
            </div>
          </Card>
        )}
        {delta && a && (
          <Card title={`So sánh với Response tại cùng K = ${fmtPct(a.pct, 0)}`}>
            <Descriptions
              column={1}
              items={[
                {
                  key: 'r',
                  label: 'Response — số suất thực tế ước tính',
                  children: fmtInt(series.response.test[ix].offers),
                },
                { key: 'd', label: 'Chênh lệch lợi nhuận ước tính', children: money(delta.value) },
                { key: 'ci', label: 'CI 95% ghép cặp', children: `[${money(delta.lower)}; ${money(delta.upper)}]` },
                {
                  key: 'e',
                  label: 'Diễn giải',
                  children: !Number.isFinite(delta.sd)
                    ? 'Thiếu dữ liệu phương sai chênh lệch.'
                    : delta.lower > 0
                      ? 'Có bằng chứng chênh lệch dương tại K này.'
                      : delta.upper < 0
                        ? 'Có bằng chứng chênh lệch âm tại K này.'
                        : 'Chưa đủ bằng chứng về chênh lệch.',
                },
              ]}
            />
            <div className="hint">
              Cùng hạn mức mục tiêu không nhất thiết cùng số suất thực tế; đây là phân tích bổ sung.
            </div>
          </Card>
        )}
        {a && (
          <Card title={`Cấu thành lợi nhuận — ${label(active)} (từ test, đã quy đổi)`}>
            <ProfitWaterfall
              contribution={margin * a.incremental}
              contactCost={contactCost * a.offers}
              discountCost={discount * a.purchases}
              net={a.profit}
              format={money}
            />
            <div className="hint">Các khoản chi phí làm giảm lợi nhuận đóng góp; thanh cuối là lợi nhuận tăng thêm ròng. Đây là phân tích kinh tế giả định.</div>
            <Descriptions
              bordered
              column={1}
              items={[
                {
                  key: 'i',
                  label: 'Lợi nhuận đóng góp từ khách mua tăng thêm',
                  children: money(margin * a.incremental),
                },
                { key: 'c', label: 'Trừ chi phí liên lạc', children: money(contactCost * a.offers) },
                { key: 'p', label: 'Trừ chi phí giảm giá giả định', children: money(discount * a.purchases) },
                {
                  key: 'net',
                  label: 'Lợi nhuận tăng thêm ròng',
                  children: <Typography.Text strong>{money(a.profit)}</Typography.Text>,
                },
              ]}
            />
          </Card>
        )}
        <Collapse
          items={[
            {
              key: 'method',
              label: 'Phương pháp đánh giá và giới hạn',
              children: (
                <>
                  <Typography.Paragraph>
                    IPW ước lượng số khách mua tăng thêm (I) và số khách mua nếu can thiệp (P). Lợi nhuận = m × I − c ×
                    N − d × P. N là số suất thực tế. Giảm giá bình quân giả định trên mỗi khách mua được can thiệp,
                    không phải chi phí quan sát.
                  </Typography.Paragraph>
                  <Typography.Paragraph>
                    Chọn K trên validation: lợi nhuận dùng quy tắc một sai số chuẩn (bao gồm K = 0); ngân sách tối đa
                    hóa số suất trong giới hạn chi phí ước tính; mục tiêu chọn K nhỏ nhất đạt mức tăng ước tính. Đánh
                    giá lại đúng K trên test.
                  </Typography.Paragraph>
                  <Typography.Paragraph>
                    Paired Poisson bootstrap {curves?.n_bootstrap ?? '—'} lần; CI xấp xỉ chuẩn từ hiệp phương sai của I,
                    N, P. Ngoại suy quy mô chỉ nhân ước lượng và CI theo hệ số, không mô phỏng độ bất định của chiến
                    dịch mới. Kết quả phụ thuộc giả định chi phí và quần thể tương đồng; thay đổi giả định sau khi xem
                    test là khám phá, không phải kiểm định xác nhận mới. Nên thử A/B trước khi áp dụng.
                  </Typography.Paragraph>
                </>
              ),
            },
          ]}
        />
      </div>
    </>
  );
}
