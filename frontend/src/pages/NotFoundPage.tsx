import { Button, Result } from 'antd';
import { useNavigate } from 'react-router-dom';

export function NotFoundPage() {
  const navigate = useNavigate();
  return (
    <Result
      status="404"
      title="Không có trang này"
      subTitle="Đường dẫn không tồn tại trong ứng dụng."
      extra={
        <Button type="primary" onClick={() => navigate('/')}>
          Về trang Tổng quan
        </Button>
      }
    />
  );
}
