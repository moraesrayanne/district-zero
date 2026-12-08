import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { dashboardKeys } from '../keys';
import { getDashboardRepository } from '../repository';
import { MockDashboardRepository } from '../mock/repository';

import { SCENARIOS } from './scenarios';

type Density = 'comfortable' | 'compact';

// Development only: the marker below is what `yarn test:dist` looks for in the production bundle.
const HEADING = 'Cenário de desenvolvimento';

// A floating control that puts the sample server in each state of the design, so the Painel can
// be compared with the prancha without clicking through the whole sequence.
export default function ScenarioPicker() {
  const queryClient = useQueryClient();
  const repository = getDashboardRepository();
  const [scenario, setScenario] = useState('default');
  const [density, setDensity] = useState<Density>(
    document.documentElement.dataset.density === 'compact' ? 'compact' : 'comfortable',
  );

  if (!(repository instanceof MockDashboardRepository)) return null;

  function choose(id: string) {
    setScenario(id);
    const chosen = SCENARIOS.find((candidate) => candidate.id === id);
    if (!chosen || !(repository instanceof MockDashboardRepository)) return;

    if (id === 'loading') {
      repository.hold();
      void queryClient.resetQueries({ queryKey: dashboardKeys.all });
      return;
    }
    repository.load(chosen.snapshot());
  }

  function chooseDensity(next: Density) {
    setDensity(next);
    document.documentElement.dataset.density = next;
  }

  const field = 'rounded-sm border border-border-strong bg-surface-1 px-2 py-1 text-xs text-text';

  return (
    <aside
      aria-label={HEADING}
      className="fixed bottom-3 right-3 z-40 flex w-[260px] flex-col gap-2 rounded-md border border-border-strong bg-surface-3 p-3 shadow-1 max-md:bottom-[104px] max-md:right-2"
    >
      <p className="font-mono text-[11px] text-text-muted">{HEADING}</p>
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        Estado do Painel
        <select value={scenario} onChange={(event) => choose(event.target.value)} className={field}>
          {SCENARIOS.map(({ id, label, design }) => (
            <option key={id} value={id}>
              {design} · {label}
            </option>
          ))}
        </select>
      </label>
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        Densidade
        <select
          value={density}
          onChange={(event) => chooseDensity(event.target.value as Density)}
          className={field}
        >
          <option value="comfortable">Confortável</option>
          <option value="compact">Compacta</option>
        </select>
      </label>
    </aside>
  );
}
