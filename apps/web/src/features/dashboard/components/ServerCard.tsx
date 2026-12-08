import { ServerStepper } from '@/shared/ui/ServerStepper';
import { StatusBadge } from '@/shared/ui/StatusBadge';
import { cn } from '@/shared/utils/cn';

import { statusSubtitle, timeSummary, type PanelLayout } from '../format';
import type { DashboardSnapshot } from '../types';

interface ServerCardProps {
  snapshot: DashboardSnapshot;
  layout: PanelLayout;
}

function Field({
  label,
  mono,
  note,
  mobile,
  children,
}: {
  label: string;
  mono?: boolean;
  note?: string;
  mobile?: boolean;
  children: string;
}) {
  return (
    <div className={mobile ? 'flex-1 text-[12.5px] text-text-muted' : undefined}>
      <p className={cn('text-text-muted', mobile ? 'text-[12.5px]' : 'text-xs')}>{label}</p>
      <p className={cn('mt-0.5 text-sm font-medium text-text', mono && 'font-mono')}>{children}</p>
      {note && <p className="mt-px text-[11.5px] text-text-muted">{note}</p>}
    </div>
  );
}

function Stepper({ snapshot, vertical }: { snapshot: DashboardSnapshot; vertical: boolean }) {
  if (snapshot.status !== 'starting' && snapshot.status !== 'updating') return null;

  return (
    <ServerStepper
      current={snapshot.step}
      tone={snapshot.status === 'updating' ? 'updating' : 'transition'}
      orientation={vertical ? 'vertical' : 'horizontal'}
      durations={snapshot.stepDurations}
    />
  );
}

// "Servidor": the state, what the server is doing about it, and the versions and the time.
export function ServerCard({ snapshot, layout }: ServerCardProps) {
  const mobile = layout === 'mobile';
  const time = timeSummary(snapshot);
  const subtitle = statusSubtitle(snapshot, layout);

  if (mobile) {
    return (
      <section
        aria-labelledby="server-card-title"
        className="flex flex-col gap-3.5 rounded-[14px] border border-border bg-surface-2 p-4"
      >
        <div className="flex items-center justify-between">
          <h2 id="server-card-title" className="text-[13px] font-medium text-text-muted">
            Servidor
          </h2>
          <span className="font-mono text-xs text-text-muted">{snapshot.gameVersion}</span>
        </div>
        <div>
          <StatusBadge status={snapshot.status} size="lg" role="status" />
          <p className="mt-2 text-[13.5px] text-text-muted">{subtitle}</p>
        </div>
        <Stepper snapshot={snapshot} vertical />
        <div className="flex gap-4 border-t border-border pt-3">
          <Field label={time.label} mobile>
            {time.value}
          </Field>
          <Field label="Versão nova" mono mobile>
            {snapshot.newVersion ?? '—'}
          </Field>
        </div>
      </section>
    );
  }

  return (
    <section
      aria-labelledby="server-card-title"
      className="flex flex-col gap-3.5 rounded-lg border border-border bg-surface-2 p-(--dz-card-padding)"
    >
      <h2 id="server-card-title" className="text-[12.5px] font-medium text-text-muted">
        Servidor
      </h2>
      <div className="flex flex-wrap items-center gap-2.5">
        <StatusBadge status={snapshot.status} size="md" role="status" />
        <span className="text-[13px] text-text-muted">{subtitle}</span>
      </div>
      <Stepper snapshot={snapshot} vertical={false} />
      <div className="mt-auto grid grid-cols-3 gap-3 border-t border-border pt-3">
        <Field label="Versão do jogo" mono>
          {snapshot.gameVersion}
        </Field>
        <Field label="Versão nova" mono note={snapshot.newVersion ? 'instala ao ligar' : undefined}>
          {snapshot.newVersion ?? '—'}
        </Field>
        <Field label={time.label}>{time.value}</Field>
      </div>
    </section>
  );
}
