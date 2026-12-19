import { createRootRouteWithContext } from '@tanstack/react-router';

import type { SessionSource } from '@/app/guards/session';
import { RootLayout } from '@/app/layout/RootLayout';

export interface RouterContext {
  session: SessionSource;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  // Required by the StaticData type; the pages bring their own title and layout.
  staticData: { title: '', desktopOnly: false, layout: 'app' },
  component: RootLayout,
});
