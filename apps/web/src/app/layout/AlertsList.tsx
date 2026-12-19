import type { Alert, AlertKind } from '@dz/shared';
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';

import {
  BackupFailedBanner,
  BackupRunningBanner,
  GameUpdateBanner,
  useAlerts,
} from '@/features/alerts';
import { PendingChangesAlert, UnappliedChangesAlert } from '@/features/changes';
import { Button } from '@/shared/ui/primitives/button';

interface AlertsListProps {
  // Restarts the server to apply what waits (the same flow as the "Reiniciar" button).
  onRestartToApply: () => void;
}

type Renderers = {
  [K in AlertKind]: (alert: Extract<Alert, { kind: K }>, context: Context) => ReactNode;
};

interface Context {
  announce: boolean;
  onRestartToApply: () => void;
}

// A kind of alert in @dz/shared without an entry here fails the typecheck.
const RENDERERS: Renderers = {
  'backup.failed': (alert, { announce }) => (
    <BackupFailedBanner alert={alert} announce={announce} />
  ),
  'backup.running': (alert) => <BackupRunningBanner alert={alert} />,
  'changes.pending': () => <PendingChangesAlert />,
  'game.update_available': (alert) => <GameUpdateBanner alert={alert} />,
  'changes.unapplied': (_alert, { onRestartToApply }) => (
    <UnappliedChangesAlert
      action={
        <Button size="sm" onClick={onRestartToApply}>
          Reiniciar para aplicar
        </Button>
      }
    />
  ),
};

const FOCUSABLE = 'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])';

// The place of one alert. When it goes away with the focus inside it, `onVacated` is called while
// the node is still in the page, so the focus does not fall to the start of the document.
function AlertSlot({ children, onVacated }: { children: ReactNode; onVacated: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const vacated = useRef(onVacated);
  useEffect(() => {
    vacated.current = onVacated;
  });

  useLayoutEffect(() => {
    const slot = ref.current;
    return () => {
      if (slot?.contains(document.activeElement)) vacated.current();
    };
  }, []);

  return (
    <div ref={ref} data-alert-slot className="contents">
      {children}
    </div>
  );
}

// The alerts of the top of the Painel, in the order the API sends them (the most severe first).
// Draws nothing while there is none, and nothing when the list could not be read yet.
export function AlertsList({ onRestartToApply }: AlertsListProps) {
  const { data: alerts } = useAlerts();
  // The failures already announced to the screen reader in this visit.
  const [announced] = useState(() => new Set<string>());
  useEffect(() => {
    for (const alert of alerts ?? []) announced.add(alert.id);
  }, [alerts, announced]);

  // The next alert gets the focus, or the title of the page when there is none left.
  const moveFocus = useCallback(() => {
    setTimeout(() => {
      const next = document.querySelector<HTMLElement>(`[data-alert-slot] :is(${FOCUSABLE})`);
      (next ?? document.querySelector<HTMLElement>('h1'))?.focus();
    }, 0);
  }, []);

  return alerts?.map((alert) => (
    <AlertSlot key={alert.id} onVacated={moveFocus}>
      {(RENDERERS[alert.kind] as (alert: Alert, context: Context) => ReactNode)(alert, {
        announce: !announced.has(alert.id),
        onRestartToApply,
      })}
    </AlertSlot>
  ));
}
