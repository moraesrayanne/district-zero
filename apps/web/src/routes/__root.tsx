import { createRootRoute } from '@tanstack/react-router';

import { RootLayout } from '@/app/layout/RootLayout';

export const Route = createRootRoute({
  // Required by the StaticData type; the pages bring their own title and layout.
  staticData: { title: '', desktopOnly: false, layout: 'app' },
  component: RootLayout,
});
