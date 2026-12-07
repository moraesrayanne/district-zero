import { Outlet } from '@tanstack/react-router';

import { DesktopOnlyNotice } from '@/app/guards/DesktopOnlyNotice';
import { useIsMobile } from '@/shared/hooks/useIsMobile';

import { AppShell } from './AppShell';
import { BareLayout } from './BareLayout';
import {
  useDocumentTitle,
  useFocusHeadingOnNavigation,
  useIsDesktopOnlyRoute,
  useLayoutName,
} from './page-state';

export function RootLayout() {
  const layout = useLayoutName();
  useDocumentTitle();
  useFocusHeadingOnNavigation();

  const isMobile = useIsMobile();
  const desktopOnly = useIsDesktopOnlyRoute();

  const Layout = layout === 'bare' ? BareLayout : AppShell;
  return <Layout>{desktopOnly && isMobile ? <DesktopOnlyNotice /> : <Outlet />}</Layout>;
}
