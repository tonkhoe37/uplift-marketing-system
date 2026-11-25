import { ExperimentOutlined } from '@ant-design/icons';
import { Alert, Button, Drawer, FloatButton, Form, Radio, Select, Space, Switch, Typography } from 'antd';
import { useEffect, useState } from 'react';
import { useConfig } from '../context/ConfigContext';
import {
  getMockSettings,
  resetMockSettings,
  subscribeMockSettings,
  updateMockSettings,
  type EvalMode,
  type FailMode,
} from '../mocks/state';

/**
 * Bảng điều khiển Backend giả. CHỈ có khi chạy `npm run dev:mock`, không có trong bản build thật.
 * Dùng để tự kiểm tra các mục D3 (3 trạng thái trang Đánh giá, lỗi 503, model chưa sẵn sàng).
 */
export default function MockPanel() {
  const [open, setOpen] = useState(false);
  const [settings, setSettings] = useState(getMockSettings());
  const { reload } = useConfig();

  useEffect(() => subscribeMockSettings(() => setSettings(getMockSettings())), []);

  const change = (patch: Parameters<typeof updateMockSettings>[0], reloadConfig = false) => {
    updateMockSettings(patch);
    if (reloadConfig) reload();
  };

  return (
    <>
      <FloatButton
        icon={<ExperimentOutlined />}
        description="Mock"
        shape="square"
        type="primary"
        style={{ insetInlineEnd: 24, insetBlockEnd: 24 }}
        onClick={() => setOpen(true)}
        tooltip="Bảng điều khiển Backend giả"
      />
      <Drawer title="Backend giả (MSW)" open={open} onClose={() => setOpen(false)} width={380}>
        <Alert
          type="info"
          showIcon
          style={{ marginBottom: 16 }}
          message="Chỉ dùng khi phát triển"
          description="Các request tới /api/v1 đang được trả lời ngay trong trình duyệt bằng dữ liệu giả (mock: true). Dữ liệu sẽ mất khi tải lại trang."
        />
        <Form layout="vertical">
          <Form.Item label="Model sẵn sàng (model_ready)">
            <Switch checked={settings.modelReady} onChange={(v) => change({ modelReady: v }, true)} />
          </Form.Item>
          <Form.Item label="Trạng thái báo cáo đánh giá (GET /evaluation)">
            <Radio.Group
              value={settings.evalMode}
              onChange={(e) => change({ evalMode: e.target.value as EvalMode })}
              optionType="button"
              options={[
                { value: 'completed', label: 'completed' },
                { value: 'pending', label: 'pending' },
                { value: 'failed', label: 'failed' },
              ]}
            />
          </Form.Item>
          <Form.Item label="Giả lập lỗi khi chạy phân bổ (POST /allocations)">
            <Select
              value={settings.failMode}
              onChange={(v: FailMode) => change({ failMode: v })}
              options={[
                { value: 'none', label: 'Không lỗi' },
                { value: 'MODEL_NOT_READY', label: '503 MODEL_NOT_READY' },
                { value: 'MODEL_TIMEOUT', label: '503 MODEL_TIMEOUT' },
                { value: 'MODEL_BAD_RESPONSE', label: '502 MODEL_BAD_RESPONSE' },
              ]}
            />
          </Form.Item>
          <Form.Item label="Độ trễ mạng giả lập">
            <Radio.Group
              value={settings.latencyMs}
              onChange={(e) => change({ latencyMs: e.target.value as number })}
              optionType="button"
              options={[
                { value: 0, label: '0 ms' },
                { value: 250, label: '250 ms' },
                { value: 1000, label: '1 giây' },
              ]}
            />
          </Form.Item>
        </Form>
        <Space direction="vertical">
          <Button
            onClick={() => {
              resetMockSettings();
              window.location.reload();
            }}
          >
            Khôi phục mặc định và nạp lại dữ liệu mẫu
          </Button>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            Dữ liệu mẫu: 1 tập 200 khách (examples/sample_candidates_MOCK.csv) và 1 kịch bản K = 20%.
          </Typography.Text>
        </Space>
      </Drawer>
    </>
  );
}
