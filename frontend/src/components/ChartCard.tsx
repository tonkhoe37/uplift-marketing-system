import { Card, Segmented } from 'antd';
import { useState, type ReactNode } from 'react';

interface Props {
  title: ReactNode;
  extra?: ReactNode;
  chart: ReactNode;
  table?: ReactNode;
  caption?: ReactNode;
}

/** Mỗi biểu đồ có kèm dạng bảng (để đọc chính xác số liệu, không phụ thuộc màu sắc). */
export function ChartCard({ title, extra, chart, table, caption }: Props) {
  const [view, setView] = useState<'chart' | 'table'>('chart');
  return (
    <Card
      title={title}
      extra={table === undefined ? extra :
        <span style={{ display: 'inline-flex', gap: 12, alignItems: 'center' }}>
          {extra}
          <Segmented
            size="small"
            value={view}
            onChange={(v) => setView(v as 'chart' | 'table')}
            options={[
              { value: 'chart', label: 'Biểu đồ' },
              { value: 'table', label: 'Bảng' },
            ]}
          />
        </span>
      }
    >
      {view === 'chart' || table === undefined ? chart : table}
      {caption && <div className="chart-caption">{caption}</div>}
    </Card>
  );
}
