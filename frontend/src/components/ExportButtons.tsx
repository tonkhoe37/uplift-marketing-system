import { DownloadOutlined } from '@ant-design/icons';
import { App, Button, Dropdown, Space } from 'antd';
import { useState } from 'react';
import { api } from '../api/endpoints';
import { userMessage } from '../api/errors';
import type { ExportScope } from '../api/types';
import { saveBlob } from '../lib/download';

/** Xuất CSV LUÔN qua API export của Backend (mục D2), không tự tạo CSV ở Frontend. */
async function runExport(allocationId: string, scope: ExportScope) {
  const { blob, filename } = await api.exportAllocation(allocationId, scope);
  saveBlob(blob, filename ?? `allocation_${allocationId}_${scope}.csv`);
}

export function ExportButtons({ allocationId, compact = false }: { allocationId: string; compact?: boolean }) {
  const { message } = App.useApp();
  const [busy, setBusy] = useState<ExportScope | null>(null);

  const go = async (scope: ExportScope) => {
    setBusy(scope);
    try {
      await runExport(allocationId, scope);
      message.success(scope === 'all' ? 'Đã tải CSV tất cả khách.' : 'Đã tải CSV khách được chọn.');
    } catch (e) {
      message.error(userMessage(e));
    } finally {
      setBusy(null);
    }
  };

  if (compact) {
    return (
      <Dropdown
        menu={{
          items: [
            { key: 'selected', label: 'Chỉ khách được chọn' },
            { key: 'all', label: 'Tất cả khách' },
          ],
          onClick: ({ key }) => void go(key as ExportScope),
        }}
      >
        <Button size="small" icon={<DownloadOutlined />} loading={busy !== null}>
          CSV
        </Button>
      </Dropdown>
    );
  }

  return (
    <Space wrap>
      <Button icon={<DownloadOutlined />} loading={busy === 'selected'} onClick={() => void go('selected')}>
        Tải CSV khách được chọn
      </Button>
      <Button icon={<DownloadOutlined />} loading={busy === 'all'} onClick={() => void go('all')}>
        Tải CSV tất cả khách
      </Button>
    </Space>
  );
}
