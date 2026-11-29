import { Button, Result } from 'antd';
import { Component, type ErrorInfo, type ReactNode } from 'react';

interface Props {
  children: ReactNode;
}
interface State {
  error: Error | null;
}

/** Bắt lỗi khi vẽ giao diện để app không bị trắng trang (mục D3). */
export class ErrorBoundary extends Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Lỗi hiển thị giao diện:', error, info.componentStack);
  }

  render() {
    if (this.state.error) {
      return (
        <Result
          status="warning"
          title="Không hiển thị được trang này"
          subTitle={`Dữ liệu nhận được có thể không đúng định dạng. Chi tiết: ${this.state.error.message}`}
          extra={
            <Button type="primary" onClick={() => this.setState({ error: null })}>
              Thử hiển thị lại
            </Button>
          }
        />
      );
    }
    return this.props.children;
  }
}
