import { PlayCircleOutlined, PlusOutlined, ReloadOutlined } from '@ant-design/icons';
import { App, Button, Card, Col, Empty, Form, Input, Row, Select, Space, Table, Tag, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
    { title: 'Mô tả', dataIndex: 'description', render: (v: string | null) => v ?? <span className="null-cell">—</span> },
    { title: 'Ưu đãi', dataIndex: 'treatment_id', render: (v: string) => <Tag>{v}</Tag> },
    { title: 'Hạn mức', dataIndex: 'budget', render: (b: Budget) => fmtBudget(b) },
    { title: 'Thời gian tạo', dataIndex: 'created_at', render: fmtDateTime },
    {
      title: '',
      key: 'actions',
      align: 'right',
      render: (_, r) => (
        <Button size="small" icon={<PlayCircleOutlined />} onClick={() => navigate(`/allocate?campaign=${encodeURIComponent(r.campaign_id)}`)}>
          Phân bổ
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHead
        title="Kịch bản ưu đãi"
        description="Kịch bản xác định loại ưu đãi và hạn mức K mặc định. Mỗi lần phân bổ có thể đặt lại K mà không cần tạo kịch bản mới."
      />
      <Row gutter={[16, 16]}>
        <Col xs={24} xl={9}>
          <Card title="Tạo kịch bản">
            <Form<FormValues> form={form} layout="vertical" onFinish={submit} requiredMark="optional" disabled={!config}>
              <Form.Item
                name="name"
                label="Tên kịch bản"
                rules={[
                  { required: true, whitespace: true, message: 'Vui lòng nhập tên kịch bản.' },
                  { max: 200, message: 'Tối đa 200 ký tự.' },
                ]}
              >
                <Input placeholder="Ví dụ: Coupon tháng 12" maxLength={200} />
              </Form.Item>
              <Form.Item name="description" label="Mô tả" rules={[{ max: 2000, message: 'Tối đa 2000 ký tự.' }]}>
                <Input.TextArea rows={3} maxLength={2000} placeholder="Mục tiêu, thời gian áp dụng…" />
              </Form.Item>
              <Form.Item
                name="treatment_id"
                label="Loại ưu đãi"
                rules={[{ required: true, message: 'Vui lòng chọn loại ưu đãi.' }]}
                extra={config && !config.treatment.verified ? 'Model báo treatment này chưa được xác minh.' : undefined}
              >
                <Select
                  options={
                    config
                      ? [
                          {
                            value: config.treatment.treatment_id,
                            label: `${config.treatment.label} (${config.treatment.treatment_id})`,
                          },
                        ]
                      : []
                  }
                />
              </Form.Item>
              <Form.Item
                name="budget"
                label="Hạn mức K"
                rules={[{ validator: budgetValidator(maxK) }]}
                extra="Phần trăm tính trên số khách đủ điều kiện: K = max(1, làm tròn lên(số khách đủ điều kiện × % / 100))."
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
            {campaigns.error !== null && <ApiErrorAlert error={campaigns.error} onRetry={campaigns.reload} style={{ marginBottom: 12 }} />}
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
