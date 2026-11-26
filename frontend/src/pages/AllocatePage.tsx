import { BarChartOutlined, PlayCircleOutlined } from '@ant-design/icons';
import { Alert, App, Button, Card, Col, Empty, Form, InputNumber, Radio, Row, Select, Space, Switch, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/endpoints';
import type { Allocation, AllocationSummary, Budget, CreateAllocationRequest, Method, UpliftVariant } from '../api/types';
import { AllocationResult } from '../components/AllocationResult';
import { ApiErrorAlert } from '../components/ApiErrorAlert';
import { BudgetInput, budgetValidator } from '../components/BudgetInput';
import { MethodTag } from '../components/MethodTag';
import { PageHead } from '../components/PageHead';
import { useConfig } from '../context/ConfigContext';
import { useAsync } from '../hooks/useAsync';
import { fmtBudget, fmtDateTime, fmtInt } from '../lib/format';
import { METHOD_HINT, METHOD_LABEL, STATUS_LABEL, VARIANT_LABEL } from '../lib/labels';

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
  const [runsNonce, setRunsNonce] = useState(0);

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
        (campaigns.data.items.some((c) => c.campaign_id === urlCampaign) ? (urlCampaign as string) : campaigns.data.items[0]?.campaign_id),
      batch_id:
        current.batch_id ??
        (batches.data.items.some((b) => b.batch_id === urlBatch) ? (urlBatch as string) : batches.data.items[0]?.batch_id),
      method: current.method ?? (isMethod(urlMethod) ? urlMethod : config.defaults.method),
      variant: current.variant ?? ((config.defaults.variant as UpliftVariant | null) ?? 'default'),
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

  const runs = useAsync(
    () => (batchId ? api.listAllocations({ batch_id: batchId }) : Promise.resolve({ items: [] as AllocationSummary[] })),
    [batchId, runsNonce],
  );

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
    setRunError(null);
    try {
      const allocation = await api.createAllocation(body);
      setResult(allocation);
      setRunsNonce((n) => n + 1);
      setParams({ campaign: values.campaign_id, batch: values.batch_id, id: allocation.allocation_id }, { replace: true });
      message.success(`Đã chọn ${fmtInt(allocation.selected_count)} khách bằng ${METHOD_LABEL[allocation.method]}.`);
    } catch (e) {
      setRunError(e);
    } finally {
      setRunning(false);
    }
  };

  const runColumns: ColumnsType<AllocationSummary> = useMemo(
    () => [
      { title: 'Thời gian', dataIndex: 'created_at', render: fmtDateTime, width: 170 },
      { title: 'Phương pháp', key: 'm', render: (_, r) => <MethodTag method={r.method} variant={r.variant} /> },
      { title: 'K', dataIndex: 'k_effective', align: 'right', render: fmtInt },
      { title: 'Được chọn', dataIndex: 'selected_count', align: 'right', render: fmtInt },
      { title: 'Trạng thái', dataIndex: 'status', render: (s: AllocationSummary['status']) => <Tag color={s === 'approved' ? 'green' : undefined}>{STATUS_LABEL[s]}</Tag> },
      {
        title: '',
        key: 'view',
        align: 'right',
        render: (_, r) =>
          r.allocation_id === result?.allocation_id ? (
            <Tag color="blue" style={{ marginInlineEnd: 0 }}>Đang xem</Tag>
          ) : (
            <a
              onClick={() => {
                setParams({ campaign: r.campaign_id, batch: r.batch_id, id: r.allocation_id }, { replace: true });
              }}
            >
              Xem
            </a>
          ),
      },
    ],
    [result?.allocation_id, setParams],
  );

  const noData = campaigns.data && batches.data && (campaigns.data.items.length === 0 || batches.data.items.length === 0);
  const schemaMismatch = !!(batch && config?.feature_schema_version && batch.feature_schema_version !== config.feature_schema_version);

  return (
    <>
      <PageHead
        title="Chạy phân bổ"
        description="Chọn kịch bản, tập khách và phương pháp. Backend gọi Model để chấm điểm rồi chọn tối đa K khách. Đổi K hoặc phương pháp chỉ cần chạy lại, không phải nhập lại tập khách."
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
        <Col xs={24} xl={10}>
          <Card title="Thiết lập lần chạy">
            <Form<FormValues> form={form} layout="vertical" onFinish={run} disabled={!config}>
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
                help={schemaMismatch ? 'Tập này nhập với phiên bản feature khác mô hình hiện tại: cần nhập lại.' : undefined}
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
                <Form.Item name="variant" label="Biến thể Uplift">
                  <Radio.Group
                    optionType="button"
                    options={[
                      {
                        value: 'default',
                        label: `Mặc định${upliftSpec?.default_variant ? ` (${VARIANT_LABEL[upliftSpec.default_variant]})` : ''}`,
                      },
                      ...(upliftSpec?.variants ?? []).map((v) => ({ value: v, label: VARIANT_LABEL[v] })),
                    ]}
                  />
                </Form.Item>
              )}

              {method === 'random' && (
                <Form.Item
                  name="seed"
                  label="Seed"
                  rules={[{ required: true, type: 'integer', message: 'Seed phải là số nguyên.' }]}
                  extra="Cùng seed thì cùng kết quả; đổi seed để xem một lần chọn ngẫu nhiên khác."
                >
                  <InputNumber precision={0} style={{ width: 160 }} />
                </Form.Item>
              )}

              <Form.Item label="Hạn mức K" style={{ marginBottom: 8 }}>
                <Space>
                  <Form.Item name="overrideK" valuePropName="checked" noStyle>
                    <Switch />
                  </Form.Item>
                  <span>{overrideK ? 'Đặt lại K cho lần chạy này' : `Dùng hạn mức của kịch bản (${fmtBudget(campaign?.budget)})`}</span>
                </Space>
              </Form.Item>
              {overrideK && (
                <Form.Item name="budget" rules={[{ validator: budgetValidator(maxK) }]}>
                  <BudgetInput maxK={maxK} />
                </Form.Item>
              )}

              {config && !config.model_ready && (
                <Alert type="warning" showIcon style={{ marginBottom: 12 }} message="Mô hình chưa sẵn sàng, lần chạy có thể bị từ chối." />
              )}

              <Button type="primary" htmlType="submit" size="large" icon={<PlayCircleOutlined />} loading={running}>
                Chạy phân bổ
              </Button>
            </Form>
          </Card>
        </Col>

        <Col xs={24} xl={14}>
          <Card
            title="Các lần chạy trên tập khách này"
            extra={
              batchId && (
                <Button size="small" icon={<BarChartOutlined />} onClick={() => navigate(`/compare?batch=${encodeURIComponent(batchId)}`)}>
                  So sánh Response và Uplift
                </Button>
              )
            }
          >
            <Table<AllocationSummary>
              rowKey="allocation_id"
              size="small"
              columns={runColumns}
              dataSource={runs.data?.items ?? []}
              loading={runs.loading && !runs.data}
              pagination={{ pageSize: 6, hideOnSinglePage: true }}
              locale={{ emptyText: <Empty description="Chưa có lần chạy nào trên tập này." image={Empty.PRESENTED_IMAGE_SIMPLE} /> }}
            />
            <div className="hint" style={{ marginTop: 8 }}>
              Gợi ý demo: chạy lần lượt Random, Response và Uplift trên cùng tập khách, rồi mở màn hình So sánh.
            </div>
          </Card>
        </Col>
      </Row>

      {runError !== null && <ApiErrorAlert error={runError} context="allocation" style={{ marginTop: 16 }} />}

      {result && (
        <div style={{ marginTop: 24 }}>
          <Typography.Title level={4} style={{ marginBottom: 12 }}>
            Kết quả phân bổ
          </Typography.Title>
          <AllocationResult
            allocation={result}
            onChange={(a) => {
              setResult(a);
              setRunsNonce((n) => n + 1);
            }}
            campaignName={campaigns.data?.items.find((c) => c.campaign_id === result.campaign_id)?.name}
            batchName={batches.data?.items.find((b) => b.batch_id === result.batch_id)?.name}
            extraActions={
              <Button icon={<BarChartOutlined />} onClick={() => navigate(`/compare?batch=${encodeURIComponent(result.batch_id)}`)}>
                So sánh Response và Uplift
              </Button>
            }
          />
        </div>
      )}
    </>
  );
}
