import type { ThemeConfig } from 'antd';

/**
 * Giao diện: nền xám lạnh, chữ xanh than, màu chính chàm (indigo) để không trùng với
 * các màu dữ liệu trong biểu đồ (xanh dương, cam, xanh ngọc). Font Be Vietnam Pro (hiển thị tốt tiếng Việt).
 */
export const BRAND = {
  primary: '#3949ab',
  ink: '#1d2433',
  inkSoft: '#5b6475',
  page: '#f4f6f9',
  sider: '#141a2e',
  line: '#e3e6ec',
};

export const theme: ThemeConfig = {
  token: {
    colorPrimary: BRAND.primary,
    colorInfo: BRAND.primary,
    colorLink: BRAND.primary,
    colorText: BRAND.ink,
    colorTextSecondary: BRAND.inkSoft,
    colorBgLayout: BRAND.page,
    colorBorderSecondary: BRAND.line,
    fontFamily: "'Be Vietnam Pro', system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif",
    fontSize: 14,
    borderRadius: 6,
    borderRadiusLG: 10,
  },
  components: {
    Layout: {
      siderBg: BRAND.sider,
      bodyBg: BRAND.page,
      headerBg: '#ffffff',
    },
    Menu: {
      darkItemBg: BRAND.sider,
      darkSubMenuItemBg: BRAND.sider,
      darkItemSelectedBg: BRAND.primary,
      darkItemColor: 'rgba(255,255,255,0.72)',
      darkItemHoverColor: '#ffffff',
      itemHeight: 42,
    },
    Card: {
      headerFontSize: 15,
    },
    Table: {
      headerBg: '#f7f8fb',
      headerColor: BRAND.inkSoft,
    },
  },
};
