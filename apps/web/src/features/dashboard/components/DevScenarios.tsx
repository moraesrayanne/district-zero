import { lazy, Suspense } from 'react';

// The condition must stay inline, so the build drops the import (and every scenario) in production.
const ScenarioPicker = import.meta.env.DEV ? lazy(() => import('../dev/ScenarioPicker')) : null;

export function DevScenarios() {
  if (!ScenarioPicker) return null;

  return (
    <Suspense fallback={null}>
      <ScenarioPicker />
    </Suspense>
  );
}
