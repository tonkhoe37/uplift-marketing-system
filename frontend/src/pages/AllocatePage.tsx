import { BarChartOutlined, PlayCircleOutlined } from '@ant-design/icons';
import {
  Alert,
  App,
  Button,
  Card,
  Col,
  Form,
  InputNumber,
  Radio,
  Row,
  Select,
  Space,
  Statistic,
  Table,
  Typography,
} from 'antd';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/endpoints';
import type { Allocation, Budget, CreateAllocationRequest, Method, UpliftVariant } from '../api/types';
import { AllocationResult } from '../components/AllocationResult';
import { ApiErrorAlert } from '../components/ApiErrorAlert';
import { BudgetInput, budgetValidator } from '../components/BudgetInput';
import { PageHead } from '../components/PageHead';
import { useConfig } from '../context/ConfigContext';
import { useAsync } from '../hooks/useAsync';
import { fmtBudget, fmtInt, fmtNum, fmtRatioPct } from '../lib/format';
import { METHOD_HINT, METHOD_LABEL, VARIANT_LABEL, methodLabel } from '../lib/labels';

interface FormValues {
  campaign_id?: string;
  batch_id?: string;
  method: Method;
  variant: UpliftVariant;
  seed: number;
  overrideK: boolean;
  budget?: Budget;
}

const isMethod = (v: string | null): v is Method => v === 'random' || v === 'response' || v === 'uplift';

export function AllocatePage() {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const { config } = useConfig();
  const [form] = Form.useForm<FormValues>();
  const campaigns = useAsync(() => api.listCampaigns(), []);
  const batches = useAsync(() => api.listBatches(), []);
  const [result, setResult] = useState<Allocation | null>(null);
  const [runError, setRunError] = useState<unknown>(null);
  const [running, setRunning] = useState(false);
  const [experiment, setExperiment] = useState<Allocation[]>([]);
  const [progress, setProgress] = useState('');
  const watchedBudget = Form.useWatch('budget', form);

  const method = Form.useWatch('method', form);
  const overrideK = Form.useWatch('overrideK', form);
  const campaignId = Form.useWatch('campaign_id', form);
  const batchId = Form.useWatch('batch_id', form);

  const campaign = campaigns.data?.items.find((c) => c.campaign_id === campaignId);
  const batch = batches.data?.items.find((b) => b.batch_id === batchId);
  const upliftSpec = config?.methods.find((m) => m.method === 'uplift');
  const maxK = config?.limits.max_k ?? 5000;

  // Giá trị ban đầu: lấy từ URL (?campaign=&batch=&method=) hoặc mặc định của /config
  useEffect(() => {
    if (!config || !campaigns.data || !batches.data) return;
    const current = form.getFieldsValue();
    const urlCampaign = params.get('campaign');
    const urlBatch = params.get('batch');
    const urlMethod = params.get('method');
    form.setFieldsValue({
      campaign_id:
        current.campaign_id ??
        (campaigns.data.items.some((c) => c.campaign_id === urlCampaign)
          ? (urlCampaign as string)
          : campaigns.data.items[0]?.campaign_id),
      batch_id:
        current.batch_id ??
        (batches.data.items.some((b) => b.batch_id === urlBatch)
          ? (urlBatch as string)
          : batches.data.items[0]?.batch_id),
      method: current.method ?? (isMethod(urlMethod) ? urlMethod : config.defaults.method),
      variant: current.variant ?? upliftSpec?.default_variant ?? 'default',
      seed: current.seed ?? config.defaults.seed,
      overrideK: current.overrideK ?? false,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, campaigns.data, batches.data]);

  // Khi chưa đặt lại K: ô hạn mức hiển thị hạn mức của kịch bản
  useEffect(() => {
    if (campaign && !overrideK) form.setFieldValue('budget', { ...campaign.budget });
  }, [campaign, overrideK, form]);

  // Mở lại kết quả từ URL (?id=...)
  const urlId = params.get('id');
  useEffect(() => {
    if (!urlId || result?.allocation_id === urlId) return;
    api.getAllocation(urlId).then(setResult, (e: unknown) => setRunError(e));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [urlId]);

  const run = async (values: FormValues) => {
    if (!values.campaign_id || !values.batch_id) return;
    const body: CreateAllocationRequest = {
      campaign_id: values.campaign_id,
      batch_id: values.batch_id,
      method: values.method,
      variant: values.method === 'uplift' ? values.variant : null,
      ...(values.method === 'random' ? { seed: values.seed } : {}),
      ...(values.overrideK && values.budget ? { budget: values.budget } : {}),
    };
    setRunning(true);
    setExperiment([]);
    setResult(null);
    setRunError(null);
    try {
      const allocation = await api.createAllocation(body);
      setResult(allocation);
      setParams(
        { campaign: values.campaign_id, batch: values.batch_id, id: allocation.allocation_id },
        { replace: true },
      );
      message.success(`Đã chọn ${fmtInt(allocation.selected_count)} khách bằng ${METHOD_LABEL[allocation.method]}.`);
    } catch (e) {
      setRunError(e);
    } finally {
      setRunning(false);
    }
  };

  const actualBudget = overrideK ? watchedBudget : campaign?.budget;
  const previewK =
    batch && actualBudget
      ? (actualBudget.k ??
        (actualBudget.k_pct !== null
          ? Math.max(1, Math.ceil((batch.eligible_customers * actualBudget.k_pct) / 100))
          : null))
      : null;
  const runExperiment = async () => {
    let v: FormValues;
    try {
      v = await form.validateFields();
    } catch {
      return;
    }
    if (!v.batch_id || !v.campaign_id || schemaMismatch) return;
    const methods: Pick<CreateAllocationRequest, 'method' | 'variant' | 'seed'>[] = [
      { method: 'random', seed: v.seed ?? config?.defaults.seed },
      { method: 'response' },
      ...(upliftSpec?.variants ?? []).map((variant) => ({ method: 'uplift' as const, variant })),
    ];
    setRunning(true);
    setRunError(null);
    setResult(null);
    setExperiment([]);
    const completed: Allocation[] = [];
    try {
      for (const m of methods) {
        setProgress(
          `Đang phân bổ ${METHOD_LABEL[m.method]} ${m.variant ? VARIANT_LABEL[m.variant] : ''} (${completed.length + 1}/${methods.length})`,
        );
        const a = await api.createAllocation({
          campaign_id: v.campaign_id,
          batch_id: v.batch_id,
          ...m,
          ...(v.overrideK && v.budget ? { budget: v.budget } : {}),
        });
        completed.push(a);
        setExperiment([...completed]);
      }
      message.success('Đã hoàn tất so sánh các phương pháp.');
    } catch (e) {
      setRunError(e);
    } finally {
      setRunning(false);
      setProgress('');
    }
  };

  const reference =
    experiment.find((a) => a.method === 'uplift' && a.variant === upliftSpec?.default_variant) ??
    experiment.find((a) => a.method === 'uplift');
  const referenceStats = (a: Allocation) => {
    if (
      !reference ||
      a.batch_id !== reference.batch_id ||
      a.campaign_id !== reference.campaign_id ||
      a.k_effective !== reference.k_effective ||
      a.model_version !== reference.model_version ||
      a.feature_schema_version !== reference.feature_schema_version ||
      a.mock_model !== reference.mock_model
    )
      return null;
    const lookup = new Map(reference.all_customers.map((c) => [c.customer_id, c]));
    const selected = a.selected_customers.map((c) => lookup.get(c.customer_id));
    if (!selected.every((c) => c?.p_control != null && c?.p_treated != null)) return null;
    const p0 = selected.reduce((s, c) => s + c!.p_control!, 0),
      p1 = selected.reduce((s, c) => s + c!.p_treated!, 0);
    return {
      p0: selected.length ? p0 / selected.length : null,
      p1: selected.length ? p1 / selected.length : null,
      total: p1 - p0,
      average: selected.length ? (p1 - p0) / selected.length : null,
    };
  };
  const noData =
    campaigns.data && batches.data && (campaigns.data.items.length === 0 || batches.data.items.length === 0);
  const schemaMismatch = !!(
    batch &&
    config?.feature_schema_version &&
    batch.feature_schema_version !== config.feature_schema_version
  );

  return (
    <>
      <PageHead
        title="Phân bổ ưu đãi"
        description="Thiết lập hạn mức và lựa chọn phương pháp để xác định danh sách khách hàng đề xuất."
      />

      {noData && (
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="Cần có ít nhất một tập khách và một kịch bản"
          description={
            <Space>
              <Link to="/batches">Nhập tập khách</Link>
              <Link to="/campaigns">Tạo kịch bản</Link>
            </Space>
          }
        />
      )}
      {(campaigns.error !== null || batches.error !== null) && (
        <ApiErrorAlert
          error={campaigns.error ?? batches.error}
          onRetry={() => {
            campaigns.reload();
            batches.reload();
          }}
          style={{ marginBottom: 16 }}
        />
      )}

      <Row gutter={[16, 16]}>
        <Col xs={24} xl={12}>
          <Card title="Thiết lập phân bổ">
            <Form<FormValues> form={form} layout="vertical" onFinish={run} disabled={!config || running}>
              <Form.Item name="campaign_id" label="Kịch bản" rules={[{ required: true, message: 'Chọn kịch bản.' }]}>
                <Select
                  placeholder="Chọn kịch bản"
                  loading={campaigns.loading}
                  options={(campaigns.data?.items ?? []).map((c) => ({
                    value: c.campaign_id,
                    label: `${c.name} (K mặc định: ${fmtBudget(c.budget)})`,
                  }))}
                />
              </Form.Item>
              <Form.Item
                name="batch_id"
                label="Tập khách"
                rules={[{ required: true, message: 'Chọn tập khách.' }]}
                validateStatus={schemaMismatch ? 'warning' : undefined}
                help={
                  schemaMismatch ? 'Tập này nhập với phiên bản feature khác mô hình hiện tại: cần nhập lại.' : undefined
                }
              >
                <Select
                  placeholder="Chọn tập khách"
                  loading={batches.loading}
                  options={(batches.data?.items ?? []).map((b) => ({
                    value: b.batch_id,
                    label: `${b.name} (${fmtInt(b.eligible_customers)}/${fmtInt(b.total_customers)} đủ điều kiện)`,
                  }))}
                />
              </Form.Item>

              <Form.Item name="method" label="Phương pháp" extra={method ? METHOD_HINT[method] : undefined}>
                <Radio.Group
                  optionType="button"
                  buttonStyle="solid"
                  options={(config?.methods ?? []).map((m) => ({ value: m.method, label: METHOD_LABEL[m.method] }))}
                />
              </Form.Item>

              {method === 'uplift' && (
                <Form.Item name="variant" label="Mô hình Uplift">
                  <Radio.Group
                    optionType="button"
                    options={(upliftSpec?.variants ?? []).map((v) => ({
                      value: v,
                      label: `${VARIANT_LABEL[v]}${v === upliftSpec?.default_variant ? ' (mặc định)' : ''}`,
                    }))}
                  />
                </Form.Item>
              )}

              {method === 'random' && (
                <Form.Item
                  name="seed"
                  label="Seed (tái lập kết quả ngẫu nhiên)"
                  rules={[{ required: true, type: 'integer', message: 'Seed phải là số nguyên.' }]}
                  extra="Cùng seed thì cùng kết quả; đổi seed để xem một lần chọn ngẫu nhiên khác."
                >
                  <InputNumber precision={0} style={{ width: 160 }} />
                </Form.Item>
              )}

              <Form.Item name="overrideK" label="Hạn mức phân bổ">
                <Radio.Group>
                  <Radio value={false}>Theo kịch bản ({fmtBudget(campaign?.budget)})</Radio>
                  <Radio value={true}>Thiết lập riêng</Radio>
                </Radio.Group>
              </Form.Item>
              {overrideK && (
                <Form.Item name="budget" rules={[{ validator: budgetValidator(maxK) }]}>
                  <BudgetInput maxK={maxK} />
                </Form.Item>
              )}

              {config && !config.model_ready && (
                <Alert
                  type="warning"
                  showIcon
                  style={{ marginBottom: 12 }}
                  message="Mô hình chưa sẵn sàng, lần chạy có thể bị từ chối."
                />
              )}

              <Button
                type="primary"
                htmlType="submit"
                size="large"
                icon={<PlayCircleOutlined />}
                loading={running}
                disabled={!!noData || schemaMismatch || !config?.model_ready || !batch?.eligible_customers || running}
              >
                Thực hiện phân bổ
              </Button>
            </Form>
          </Card>
        </Col>

        <Col xs={24} xl={12}>
          <div className="section-gap">
            <Card title="Tóm tắt phương án">
              <Row gutter={[16, 16]}>
                {[
                  ['Tổng số khách', batch?.total_customers],
                  ['Đủ điều kiện', batch?.eligible_customers],
                  ['Không đủ điều kiện', batch ? batch.total_customers - batch.eligible_customers : undefined],
                  ['Hạn mức tối đa', previewK],
                ].map(([label, v]) => (
                  <Col span={12} key={label}>
                    <Statistic groupSeparator="." decimalSeparator="," title={label} value={v ?? '—'} />
                  </Col>
                ))}
              </Row>
              {method === 'uplift' && (
                <Alert
                  style={{ marginTop: 16 }}
                  type="info"
                  showIcon
                  message="Chỉ chọn khách có uplift dương; có thể không sử dụng hết hạn mức."
                />
              )}
            </Card>
            <Card title="So sánh cùng điều kiện">
              <p>
                Chạy Random, Response và các mô hình Uplift trên cùng tập khách hàng, kịch bản và hạn mức. Mỗi kết quả
                được lưu riêng trong lịch sử.
              </p>
              <Button
                type="primary"
                ghost
                onClick={() => void runExperiment()}
                loading={running}
                disabled={!!noData || schemaMismatch || !config?.model_ready || !batch?.eligible_customers || running}
              >
                Thực hiện tất cả phương pháp
              </Button>
              {progress && <p aria-live="polite">{progress}</p>}
            </Card>
          </div>
        </Col>
      </Row>

      {runError !== null && <ApiErrorAlert error={runError} context="allocation" style={{ marginTop: 16 }} />}

      {experiment.length > 0 && (
        <Card title="Kết quả so sánh phân bổ" style={{ marginTop: 16 }}>
          {runError !== null && <Alert type="warning" showIcon message="So sánh chưa hoàn tất; chỉ hiển thị các phương pháp đã chạy thành công." style={{ marginBottom: 12 }} />}
          {reference && <p className="hint">Mô hình tham chiếu: {methodLabel(reference.method, reference.variant)}. Các xác suất và uplift dưới đây đều lấy từ mô hình này.</p>}
          <Table
            rowKey="allocation_id"
            dataSource={experiment}
            pagination={false}
            scroll={{ x: 1100 }}
            columns={[
              { title: 'Phương pháp', render: (_, a) => methodLabel(a.method, a.variant) },
              {
                title: 'Đã chọn / Hạn mức',
                render: (_, a) => `${fmtInt(a.selected_count)} / ${fmtInt(a.k_effective)}`,
              },
              { title: 'Suất chưa sử dụng', render: (_, a) => fmtInt(Math.max(0, a.k_effective - a.selected_count)) },
              { title: 'Xác suất mua nếu không can thiệp (TB)', render: (_, a) => fmtRatioPct(referenceStats(a)?.p0) },
              { title: 'Xác suất mua nếu can thiệp (TB)', render: (_, a) => fmtRatioPct(referenceStats(a)?.p1) },
              { title: 'Uplift trung bình (điểm %)', render: (_, a) => { const v = referenceStats(a)?.average; return v == null ? '—' : fmtNum(v * 100, 2); } },
              { title: 'Khách mua tăng thêm kỳ vọng', render: (_, a) => fmtNum(referenceStats(a)?.total, 2) },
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
          {experiment.some((a) => a.method === 'response') && experiment.some((a) => a.method === 'uplift') && (
            <Button
              onClick={() =>
                navigate(
                  `/compare?batch=${encodeURIComponent(experiment[0].batch_id)}&response=${experiment.find((a) => a.method === 'response')!.allocation_id}&uplift=${experiment.find((a) => a.method === 'uplift')!.allocation_id}`,
                )
              }
            >
              So sánh Response và Uplift
            </Button>
          )}
          <p className="hint">
            Đây là kết quả dự đoán, không phải hiệu quả thực nghiệm.{' '}
            {reference
              ? `Xác suất tham chiếu lấy từ ${methodLabel(reference.method, reference.variant)} cho mọi danh sách; chính sách dùng làm tham chiếu có lợi thế theo chính điểm dự đoán của nó.`
              : 'Chưa có mô hình Uplift tham chiếu.'}
          </p>
        </Card>
      )}
      {result && (
        <div style={{ marginTop: 24 }}>
          <Typography.Title level={4} style={{ marginBottom: 12 }}>
            Kết quả phân bổ
          </Typography.Title>
          <AllocationResult
            allocation={result}
            onChange={(a) => {
              setResult(a);
            }}
            campaignName={campaigns.data?.items.find((c) => c.campaign_id === result.campaign_id)?.name}
            batchName={batches.data?.items.find((b) => b.batch_id === result.batch_id)?.name}
            extraActions={
              <Button
                icon={<BarChartOutlined />}
                onClick={() => navigate(`/compare?batch=${encodeURIComponent(result.batch_id)}`)}
              >
                So sánh Response và Uplift
              </Button>
            }
          />
        </div>
      )}
    </>
  );
}
