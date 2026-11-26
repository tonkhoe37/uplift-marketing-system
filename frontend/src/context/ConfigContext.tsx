import { createContext, useContext, type ReactNode } from 'react';
import { api } from '../api/endpoints';
import type { AppConfig } from '../api/types';
import { useAsync } from '../hooks/useAsync';

interface ConfigContextValue {
  config: AppConfig | undefined;
  loading: boolean;
  error: unknown;
  reload: () => void;
}

const ConfigContext = createContext<ConfigContextValue>({
  config: undefined,
  loading: true,
  error: null,
  reload: () => undefined,
});

/** Gọi GET /config ngay khi mở app (mục D1.1). Form và bảng đều dựng theo dữ liệu này. */
export function ConfigProvider({ children }: { children: ReactNode }) {
  const { data, loading, error, reload } = useAsync(() => api.getConfig(), []);
  return <ConfigContext.Provider value={{ config: data, loading, error, reload }}>{children}</ConfigContext.Provider>;
}

export function useConfig(): ConfigContextValue {
  return useContext(ConfigContext);
}
