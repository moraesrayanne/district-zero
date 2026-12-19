import { lazy, Suspense } from 'react';

// The condition must stay inline, so the build drops the import (and the gallery) in production.
const UiGallery = import.meta.env.DEV ? lazy(() => import('./UiGallery')) : null;

export function UiGalleryRoute() {
  if (!UiGallery) return null;

  return (
    <Suspense fallback={null}>
      <UiGallery />
    </Suspense>
  );
}
