import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { worldKeys } from '../keys';
import { MockWorldRepository } from '../mock/repository';
import { getWorldRepository } from '../repository';

import type { WorldControls } from './controls';

type Density = 'comfortable' | 'compact';

// Development only: the marker below is what `yarn test:dist` looks for in the production bundle.
const HEADING = 'Cenário de desenvolvimento';

const SOME = { NightLength: 'Longa', Helicopter: 'Às vezes', 'ZombieConfig.RespawnHours': '48' };
const INVALID = { Helicopter: 'Às vezes', 'ZombieConfig.ZombiesCountBeforeDelete': '6000' };

type ServerState = 'ok' | 'conflict' | 'loading' | 'error';

interface Scenario {
  id: string;
  label: string;
  // The id in the prancha, so the two can be matched.
  design: string;
  server?: ServerState;
  apply: (controls: WorldControls) => void;
}

const SCENARIOS: Scenario[] = [
  { id: 'default', label: 'Interativo', design: 'Fc1', apply: () => undefined },
  {
    id: 'some',
    label: 'Com alterações não salvas',
    design: 'Fc2',
    apply: (controls) => {
      controls.setEdits(SOME);
      controls.goToCategory('time');
    },
  },
  {
    id: 'review',
    label: 'Revisar',
    design: 'Fc3',
    apply: (controls) => {
      controls.setEdits(SOME);
      controls.setReviewOpen(true);
    },
  },
  {
    id: 'conflict',
    label: 'Conflito entre administradores',
    design: 'Fc4',
    server: 'conflict',
    apply: (controls) => {
      controls.setEdits(SOME);
      controls.setReviewOpen(true);
    },
  },
  {
    id: 'invalid',
    label: 'Erro de validação',
    design: 'Fc5',
    apply: (controls) => {
      controls.setEdits(INVALID);
    },
  },
  {
    id: 'mods',
    label: 'Seção Mods e Sistema',
    design: 'We1',
    apply: (controls) => {
      controls.goToCategory('mods');
    },
  },
  {
    id: 'only-changed',
    label: 'Só alteradas do padrão',
    design: 'We2',
    apply: (controls) => {
      controls.setOnlyChanged(true);
    },
  },
  {
    id: 'empty-search',
    label: 'Busca sem resultado',
    design: 'We3',
    apply: (controls) => {
      controls.setQuery('radiação nuclear');
    },
  },
  { id: 'loading', label: 'Carregando', design: 'We4', server: 'loading', apply: () => undefined },
  {
    id: 'error',
    label: 'Erro ao ler configurações',
    design: 'We5',
    server: 'error',
    apply: () => undefined,
  },
];

// A floating control that puts the Mundo screen in each state of the design, so it can be put
// side by side with the prancha without clicking through the whole sequence.
export default function ScenarioPicker({ controls }: { controls: WorldControls }) {
  const queryClient = useQueryClient();
  const repository = getWorldRepository();
  const [scenario, setScenario] = useState('default');
  const [density, setDensity] = useState<Density>(
    document.documentElement.dataset.density === 'compact' ? 'compact' : 'comfortable',
  );

  if (!(repository instanceof MockWorldRepository)) return null;

  function choose(id: string) {
    const chosen = SCENARIOS.find((candidate) => candidate.id === id);
    if (!chosen || !(repository instanceof MockWorldRepository)) return;
    setScenario(id);

    repository.reset();
    controls.setEdits({});
    controls.setReviewOpen(false);
    controls.setQuery('');
    controls.setOnlyChanged(false);
    controls.clearConflictChoices();
    if (chosen.server === 'conflict') repository.setConflict(true);
    if (chosen.server === 'loading') repository.hold();
    if (chosen.server === 'error') repository.setFailing(true);

    void queryClient.resetQueries({ queryKey: worldKeys.all }).then(() => {
      chosen.apply(controls);
    });
  }

  function chooseDensity(next: Density) {
    setDensity(next);
    document.documentElement.dataset.density = next;
  }

  const field = 'rounded-sm border border-border-strong bg-surface-1 px-2 py-1 text-xs text-text';

  return (
    <aside
      aria-label={HEADING}
      className="fixed right-3 bottom-[76px] z-40 flex w-[260px] flex-col gap-2 rounded-md border border-border-strong bg-surface-3 p-3 shadow-1"
    >
      <p className="font-mono text-[11px] text-text-muted">{HEADING}</p>
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        Estado do Mundo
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
          onChange={(event) => {
            chooseDensity(event.target.value === 'compact' ? 'compact' : 'comfortable');
          }}
          className={field}
        >
          <option value="comfortable">Confortável</option>
          <option value="compact">Compacta</option>
        </select>
      </label>
    </aside>
  );
}
