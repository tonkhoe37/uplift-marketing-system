import { Alert, Card, Table, Tag } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import type { SupplementaryAnalysis, SupplementaryRow } from '../api/types';
import { STATUS } from '../lib/colors';
import { fmtNum, fmtPct, fmtSigned } from '../lib/format';
import { MethodTag } from './MethodTag';

/** Phân tích bổ sung (sau khi xem test): chỉ hiển thị, không đổi kết luận chính thức. */
export function SupplementaryCard({ s, kPrimary }: { s: SupplementaryAnalysis; kPrimary: number | null }) {
  const columns: ColumnsType<SupplementaryRow> = [
    { title: 'Phương pháp', key: 'm', render: (_, r) => <MethodTag method={r.method} variant={r.variant} /> },
    {
      title: 'K',
      dataIndex: 'target_k_pct',
      align: 'right',
      render: (v: number) => <span style={{ fontWeight: v === kPrimary ? 700 : 400 }}>{fmtPct(v, 0)}</span>,
    },
    {
      title: 'Khách mua tăng thêm [CI95]',
      key: 'inc',
      align: 'right',
      render: (_, r) => (
        <span className="num">
          {fmtNum(r.incremental, 1)}{' '}
          <span style={{ color: '#888' }}>
            [{fmtNum(r.ci95_lower, 1)} – {fmtNum(r.ci95_upper, 1)}]
          </span>
        </span>
      ),
    },
    {
      title: 'Δ so với Response [CI95]',
      key: 'd',
      align: 'right',
      render: (_, r) => {
        const d = r.delta_vs_response;
        if (!d) return '—';
        const sig = d.ci95_lower > 0 ? STATUS.good : d.ci95_upper < 0 ? STATUS.critical : undefined;
        return (
          <span className="num" style={{ color: sig, fontWeight: sig ? 600 : 400 }}>
            {fmtSigned(d.value, 1)} [{fmtSigned(d.ci95_lower, 1)} – {fmtSigned(d.ci95_upper, 1)}]
          </span>
        );
      },
    },
  ];
  return (
    <Card
      title={
        <>
          Phân tích bổ sung <Tag color="purple">sau khi xem test</Tag>
        </>
      }
    >
      <Alert
        type="warning"
        showIcon
        style={{ marginBottom: 12 }}
        message="Không thay đổi kết luận chính thức"
        description={
          <>
            {s.description} Kết luận chính thức vẫn dựa trên ước lượng IPW đã đăng ký trong protocol (bảng phía trên).
          </>
        }
      />
      <Table
        size="small"
        rowKey={(r) => `${r.method}-${r.variant}-${r.target_k_pct}`}
        pagination={false}
        columns={columns}
        dataSource={s.rows}
        scroll={{ x: 640 }}
      />
      <div className="hint" style={{ marginTop: 8 }}>
        Δ tô xanh khi CI 95% nằm hẳn trên 0. Ước lượng: chênh lệch tỷ lệ mua (được tặng − không được tặng) trong chính
        nhóm được chọn × số khách được chọn.
      </div>
    </Card>
  );
}
