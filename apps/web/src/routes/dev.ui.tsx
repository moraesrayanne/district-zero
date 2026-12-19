import { createFileRoute, notFound } from '@tanstack/react-router';

import { UiGalleryRoute } from '@/app/dev/UiGalleryRoute';

export const Route = createFileRoute('/dev/ui')({
  staticData: { title: 'Galeria de componentes', desktopOnly: false, layout: 'app' },
  // Development only: in production the page answers as any unknown address.
  beforeLoad: () => {
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- the router's documented way
    if (!import.meta.env.DEV) throw notFound();
  },
  component: UiGalleryRoute,
});
