import { ArrowLeftOutlined, BarChartOutlined } from '@ant-design/icons';
import { Button, Card, Skeleton, Space } from 'antd';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/endpoints';
import { AllocationResult } from '../components/AllocationResult';
import { ApiErrorAlert } from '../components/ApiErrorAlert';
import { PageHead } from '../components/PageHead';
import { useAsync } from '../hooks/useAsync';

/** Xem lại chi tiết một lần phân bổ (GET /allocations/{id}) - đúng nội dung lúc tạo. */
export function AllocationDetailPage() {
  const { allocationId = '' } = useParams();
  const navigate = useNavigate();
  const detail = useAsync(() => api.getAllocation(allocationId), [allocationId]);
  const names = useAsync(async () => {
    if (!detail.data) return null;
    const [campaign, batch] = await Promise.all([
      api.getCampaign(detail.data.campaign_id).catch(() => null),
      api.getBatch(detail.data.batch_id).catch(() => null),
    ]);
    return { campaign: campaign?.name, batch: batch?.name };
  }, [detail.data?.allocation_id]);

  return (
    <>
      <PageHead
        title="Chi tiết lần phân bổ"
        extra={
          <Space>
            <Button icon={<ArrowLeftOutlined />} onClick={() => navigate('/history')}>
              Về lịch sử
            </Button>
            {detail.data && (
              <Button icon={<BarChartOutlined />} onClick={() => navigate(`/compare?batch=${encodeURIComponent(detail.data!.batch_id)}`)}>
                So sánh Response và Uplift
              </Button>
            )}
          </Space>
        }
      />
      {detail.error !== null && <ApiErrorAlert error={detail.error} onRetry={detail.reload} />}
      {detail.loading && !detail.data && (
        <Card>
          <Skeleton active />
        </Card>
      )}
      {detail.data && (
        <AllocationResult
          allocation={detail.data}
          onChange={detail.setData}
          campaignName={names.data?.campaign}
          batchName={names.data?.batch}
        />
      )}
    </>
  );
}
