import { Outlet } from '@tanstack/react-router';

import { AppShell } from './AppShell';
import { BareLayout } from './BareLayout';
import { useDocumentTitle, useFocusHeadingOnNavigation, useLayoutName } from './page-state';

export function RootLayout() {
  const layout = useLayoutName();
  useDocumentTitle();
  useFocusHeadingOnNavigation();

  const Layout = layout === 'bare' ? BareLayout : AppShell;
  return (
    <Layout>
      <Outlet />
    </Layout>
  );
}
