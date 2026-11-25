import { Alert, Button, Space, Tag } from 'antd';
import type { CSSProperties } from 'react';
import { ApiError } from '../api/client';
import { errorCode, userMessage, type ErrorContext } from '../api/errors';

interface Props {
  error: unknown;
  context?: ErrorContext;
  title?: string;
  onRetry?: () => void;
  style?: CSSProperties;
}

/** Hộp báo lỗi dùng chung: câu dễ hiểu + mã lỗi + chi tiết (customer_id, field) nếu Backend gửi kèm. */
export function ApiErrorAlert({ error, context = 'general', title, onRetry, style }: Props) {
  if (!error) return null;
  const code = errorCode(error);
  const details = error instanceof ApiError ? error.details : {};
  const detailText = Object.entries(details)
    .filter(([, v]) => v !== null && v !== undefined && typeof v !== 'object')
    .map(([k, v]) => `${k}: ${String(v)}`)
    .join(', ');

  return (
    <Alert
      type="error"
      showIcon
      style={style}
      message={title ?? userMessage(error, context)}
      description={
        <Space direction="vertical" size={4}>
          {title && <span>{userMessage(error, context)}</span>}
          {(code || detailText) && (
            <span className="hint">
              {code && <Tag style={{ marginRight: 8 }}>{code}</Tag>}
              {detailText}
            </span>
          )}
        </Space>
      }
      action={
        onRetry && (
          <Button size="small" onClick={onRetry}>
            Thử lại
          </Button>
        )
      }
    />
  );
}
