import { DashboardOutlined, FundOutlined, ExperimentOutlined, LineChartOutlined, TeamOutlined, SettingOutlined, AppstoreOutlined, HistoryOutlined, SwapOutlined } from '@ant-design/icons';
import { Layout, Menu, Tag, Tooltip } from 'antd';
import type { MenuProps } from 'antd';
import { lazy, Suspense } from 'react';
import { Outlet, useLocation, useNavigate } from 'react-router-dom';
import { USE_MOCK } from '../env';
import { ErrorBoundary } from './ErrorBoundary';
import { MockStrip, StatusBanners } from './GlobalBanners';

const MockPanel = USE_MOCK ? lazy(() => import('./MockPanel')) : null;



/** Nhóm nghiệp vụ phân bổ và phân tích mô hình. */
const items: MenuProps['items'] = [
  { key: '/', icon: <DashboardOutlined />, label: 'Tổng quan' },
  {
    type: 'group',
    key: 'flow',
    label: 'Hỗ trợ ra quyết định',
    children: [
      { key: '/batches', icon: <TeamOutlined />, label: 'Tập khách hàng' },
      { key: '/budget', icon: <FundOutlined />, label: 'Tối ưu ngân sách' },
      { key: '/campaigns', icon: <SettingOutlined />, label: 'Kịch bản ưu đãi' },
      { key: '/allocate', icon: <AppstoreOutlined />, label: 'Phân bổ ưu đãi' },
      { key: '/history', icon: <HistoryOutlined />, label: 'Lịch sử phân bổ' },
    ],
  },
  {
    type: 'group',
    key: 'model',
    label: 'Phân tích',
    children: [{key: '/compare', icon: <SwapOutlined />, label: 'So sánh phương pháp'}, { key: '/evaluation', icon: <LineChartOutlined />, label: 'Đánh giá mô hình' }],
  },
];

function selectedKey(pathname: string): string {
  if (pathname.startsWith('/allocations/')) return '/history';
  const match = ['/batches', '/campaigns', '/allocate', '/compare', '/history', '/evaluation', '/budget'].find((p) =>
    pathname.startsWith(p),
  );
  return match ?? '/';
}

export function AppLayout() {
  const navigate = useNavigate();
  const location = useLocation();

  return (
    <Layout style={{ minHeight: '100vh' }}>
      <Layout.Sider width={236} breakpoint="lg" collapsedWidth={0} theme="dark">
        <div className="brand">
          <svg width="34" height="34" viewBox="0 0 32 32" aria-hidden>
            <rect width="32" height="32" rx="7" fill="#3949ab" />
            <path d="M7 11h18v3a2 2 0 0 0 0 4v3H7v-3a2 2 0 0 0 0-4z" fill="#fff" />
            <path d="M13 12.5v7" stroke="#3949ab" strokeWidth="1.4" strokeDasharray="1.4 1.4" />
            <path d="M16.5 19l4-6" stroke="#3949ab" strokeWidth="1.6" strokeLinecap="round" />
          </svg>
          <div>
            <div className="brand-title">Phân bổ ưu đãi</div>
            <div className="brand-sub">Uplift Modeling</div>
          </div>
        </div>
        <Menu
          theme="dark"
          mode="inline"
          selectedKeys={[selectedKey(location.pathname)]}
          items={items}
          onClick={({ key }) => navigate(key)}
        />
        <div className="sider-foot">
          {USE_MOCK && (
            <Tooltip title="Request đang được Backend giả (MSW) trả lời ngay trong trình duyệt">
              <Tag color="orange" icon={<ExperimentOutlined />} style={{ marginTop: 8 }}>
                Backend giả (MSW)
              </Tag>
            </Tooltip>
          )}
        </div>
      </Layout.Sider>
      <Layout>
        <MockStrip />
        <Layout.Content>
          <div className="page">
            <StatusBanners />
            <ErrorBoundary key={location.pathname}>
              <Outlet />
            </ErrorBoundary>
          </div>
        </Layout.Content>
      </Layout>
      {MockPanel && (
        <Suspense fallback={null}>
          <MockPanel />
        </Suspense>
      )}
    </Layout>
  );
}
