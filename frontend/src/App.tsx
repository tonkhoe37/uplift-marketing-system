import { App as AntApp, ConfigProvider as AntConfigProvider } from 'antd';
import viVN from 'antd/locale/vi_VN';
import { BrowserRouter, Route, Routes } from 'react-router-dom';
import { AppLayout } from './components/AppLayout';
import { ConfigProvider } from './context/ConfigContext';
import { AllocatePage } from './pages/AllocatePage';
import { AllocationDetailPage } from './pages/AllocationDetailPage';
import { BatchesPage } from './pages/BatchesPage';
import { BudgetPage } from './pages/BudgetPage';
import { CampaignsPage } from './pages/CampaignsPage';
import { ComparePage } from './pages/ComparePage';
import { EvaluationPage } from './pages/EvaluationPage';
import { HistoryPage } from './pages/HistoryPage';
import { NotFoundPage } from './pages/NotFoundPage';
import { OverviewPage } from './pages/OverviewPage';
import { theme } from './theme';

export default function App() {
  return (
    <AntConfigProvider theme={theme} locale={viVN}>
      <AntApp>
        <ConfigProvider>
          <BrowserRouter>
            <Routes>
              <Route element={<AppLayout />}>
                <Route index element={<OverviewPage />} />
                <Route path="batches" element={<BatchesPage />} />
                <Route path="campaigns" element={<CampaignsPage />} />
                <Route path="allocate" element={<AllocatePage />} />
                <Route path="allocations/:allocationId" element={<AllocationDetailPage />} />
                <Route path="compare" element={<ComparePage />} />
                <Route path="history" element={<HistoryPage />} />
                <Route path="evaluation" element={<EvaluationPage />} />
                <Route path="budget" element={<BudgetPage />} />
                <Route path="*" element={<NotFoundPage />} />
              </Route>
            </Routes>
          </BrowserRouter>
        </ConfigProvider>
      </AntApp>
    </AntConfigProvider>
  );
}
