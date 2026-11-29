import { PlayCircleOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { Alert, App, Button, Card, Col, Empty, Form, Input, Row, Space, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { api } from '../api/endpoints';
import type { Budget, Campaign } from '../api/types';
import { ApiErrorAlert } from '../components/ApiErrorAlert';
import { BudgetInput, budgetValidator } from '../components/BudgetInput';
import { PageHead } from '../components/PageHead';
import { useConfig } from '../context/ConfigContext';
import { useAsync } from '../hooks/useAsync';
import { fmtBudget, fmtDateTime } from '../lib/format';

interface FormValues {
  name: string;
  description?: string;
  treatment_id: string;
  budget: Budget;
}

export function CampaignsPage() {
  const { message } = App.useApp();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const referencePct = Number(params.get('reference_pct'));
  const referenceMethods = new Map([
    ['random', 'Random'], ['response', 'Response'],
    ['s_learner', 'Uplift S-Learner'], ['t_learner', 'Uplift T-Learner'],
  ]);
  const referenceMethod = referenceMethods.get(params.get('reference_method') ?? '');
  const validReference = Number.isFinite(referencePct) && referencePct > 0 && referencePct <= 100;
  const { config } = useConfig();
  const campaigns = useAsync(() => api.listCampaigns(), []);
  const [form] = Form.useForm<FormValues>();
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<unknown>(null);
  const maxK = config?.limits.max_k ?? 5000;

  // Giá trị mặc định lấy từ /config, không viết cứng
  useEffect(() => {
    if (!config) return;
    if (!form.getFieldValue('treatment_id')) form.setFieldValue('treatment_id', config.treatment.treatment_id);
    if (!form.getFieldValue('budget')) form.setFieldValue('budget', { ...config.defaults.budget });
  }, [config, form]);

  const submit = async (values: FormValues) => {
    setSubmitting(true);
    setSubmitError(null);
    try {
      const campaign = await api.createCampaign({
        name: values.name.trim(),
        description: values.description?.trim() ? values.description.trim() : null,
        treatment_id: values.treatment_id,
        budget: values.budget,
      });
      message.success(`Đã tạo kịch bản "${campaign.name}".`);
      form.resetFields(['name', 'description']);
      campaigns.reload();
    } catch (e) {
      setSubmitError(e);
    } finally {
      setSubmitting(false);
    }
  };

  const columns: ColumnsType<Campaign> = [
    { title: 'Tên kịch bản', dataIndex: 'name', render: (v: string) => <Typography.Text strong>{v}</Typography.Text> },
    {
      title: 'Mô tả',
      dataIndex: 'description',
      render: (v: string | null) => v ?? <span className="null-cell">—</span>,
    },
    { title: 'Hạn mức', dataIndex: 'budget', render: (b: Budget) => fmtBudget(b) },
    { title: 'Thời gian tạo', dataIndex: 'created_at', render: fmtDateTime },
    {
      title: '',
      key: 'actions',
      align: 'right',
      render: (_, r) => (
        <Button
          size="small"
          icon={<PlayCircleOutlined />}
          onClick={() => navigate(`/allocate?campaign=${encodeURIComponent(r.campaign_id)}`)}
        >
          Phân bổ
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHead title="Kịch bản ưu đãi" description="Lưu hạn mức phân bổ để sử dụng lại cho các tập khách hàng." />
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={9}>
          <Card title="Tạo kịch bản">
            {validReference && (
              <Alert
                style={{ marginBottom: 12 }}
                type="warning"
                showIcon
                message={`Hạn mức tham chiếu X5: ${referencePct}%${referenceMethod ? ` · ${referenceMethod}` : ''}`}
                description={
                  <>
                    <div>
                      Chỉ áp dụng nếu tập khách và can thiệp tương đồng với dữ liệu nghiên cứu. Kiểm tra hạn mức trước khi
                      tạo kịch bản. Tỷ lệ không tự xác định phương pháp phân bổ; hiệu quả kinh tế tham chiếu chỉ tương ứng với phương pháp đã phân tích.
                    </div>
                    <Button
                      size="small"
                      style={{ marginTop: 8 }}
                      disabled={!config}
                      onClick={() => form.setFieldValue('budget', { k: null, k_pct: referencePct })}
                    >
                      Áp dụng tỷ lệ {referencePct}%
                    </Button>
                  </>
                }
              />
            )}
            <Form<FormValues>
              form={form}
              layout="vertical"
              onFinish={submit}
              requiredMark="optional"
              disabled={!config}
            >
              <Form.Item
                name="name"
                label="Tên kịch bản"
                rules={[
                  { required: true, whitespace: true, message: 'Vui lòng nhập tên kịch bản.' },
                  { max: 200, message: 'Tối đa 200 ký tự.' },
                ]}
              >
                <Input placeholder="Ví dụ: Phân bổ tháng 12" maxLength={200} />
              </Form.Item>
              <Form.Item name="description" label="Mô tả" rules={[{ max: 2000, message: 'Tối đa 2000 ký tự.' }]}>
                <Input.TextArea rows={3} maxLength={2000} placeholder="Mục tiêu phân bổ…" />
              </Form.Item>
              <Form.Item label="Can thiệp được mô hình hỗ trợ">
                <Typography.Text>{config?.treatment.label ?? 'Chưa tải cấu hình'}</Typography.Text>
                <div className="hint">Phạm vi cố định theo mô hình; không phải cấu hình loại voucher.</div>
              </Form.Item>
              <Form.Item name="treatment_id" hidden>
                <Input />
              </Form.Item>
              <Form.Item
                name="budget"
                label="Hạn mức phân bổ"
                rules={[{ validator: budgetValidator(maxK) }]}
                extra="Tỷ lệ được tính trên số khách đủ điều kiện."
              >
                <BudgetInput maxK={maxK} />
              </Form.Item>
              <Button type="primary" htmlType="submit" icon={<PlusOutlined />} loading={submitting}>
                Tạo kịch bản
              </Button>
            </Form>
            {submitError !== null && <ApiErrorAlert error={submitError} style={{ marginTop: 16 }} />}
          </Card>
        </Col>
        <Col xs={24} xl={15}>
          <Card
            title="Danh sách kịch bản"
            extra={
              <Space>
                <Button size="small" icon={<ReloadOutlined />} onClick={campaigns.reload} loading={campaigns.loading}>
                  Tải lại
                </Button>
              </Space>
            }
          >
            {campaigns.error !== null && (
              <ApiErrorAlert error={campaigns.error} onRetry={campaigns.reload} style={{ marginBottom: 12 }} />
            )}
            <Table<Campaign>
              rowKey="campaign_id"
              columns={columns}
              dataSource={campaigns.data?.items ?? []}
              loading={campaigns.loading && !campaigns.data}
              pagination={{ pageSize: 10 }}
              locale={{ emptyText: <Empty description="Chưa có kịch bản nào." /> }}
              scroll={{ x: 700 }}
            />
          </Card>
        </Col>
      </Row>
    </>
  );
}
