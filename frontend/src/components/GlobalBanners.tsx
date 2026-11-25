import { WarningFilled } from '@ant-design/icons';
import { Alert, Button } from 'antd';
import { useConfig } from '../context/ConfigContext';
import { ApiErrorAlert } from './ApiErrorAlert';

/**
 * Thông báo hiển thị trên MỌI trang (mục D1.1):
 *  - mock_model = true  -> banner "MOCK — KHÔNG PHẢI KẾT QUẢ THẬT"
 *  - model_ready = false -> cảnh báo model chưa sẵn sàng
 *  - không tải được /config -> báo lỗi + nút thử lại
 */
export function MockStrip() {
  const { config } = useConfig();
  if (!config?.mock_model) return null;
  return (
    <div className="mock-strip" role="status">
      <WarningFilled />
      MOCK — KHÔNG PHẢI KẾT QUẢ THẬT
      <small>Backend đang dùng mô hình giả lập. Điểm số chỉ để thử giao diện, không dùng cho báo cáo.</small>
    </div>
  );
}

export function StatusBanners() {
  const { config, error, reload, loading } = useConfig();
  return (
    <>
      {error != null && !config && (
        <ApiErrorAlert
          error={error}
          title="Không tải được cấu hình từ Backend (GET /config)"
          onRetry={reload}
          style={{ marginBottom: 16 }}
        />
      )}
      {config && !config.model_ready && (
        <Alert
          type="warning"
          showIcon
          style={{ marginBottom: 16 }}
          message="Mô hình chưa sẵn sàng"
          description="Vẫn nhập được tập khách và tạo kịch bản, nhưng chưa chạy phân bổ được. Vui lòng thử lại sau."
          action={
            <Button size="small" loading={loading} onClick={reload}>
              Kiểm tra lại
            </Button>
          }
        />
      )}
    </>
  );
}
