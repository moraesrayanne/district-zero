import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { modsKeys } from '../keys';
import { MockModsRepository } from '../mock/repository';
import { getModsRepository } from '../repository';

type Density = 'comfortable' | 'compact';

// Development only: the marker below is what `yarn test:dist` looks for in the production bundle.
const HEADING = 'Cenário de desenvolvimento';

const SCENARIOS = [
  { id: 'default', label: 'Padrão', design: 'Fb1' },
  { id: 'steam-down', label: 'Steam fora do ar', design: 'Me1' },
  { id: 'loading', label: 'Carregando (esqueleto)', design: 'Me3' },
] as const;

type ScenarioId = (typeof SCENARIOS)[number]['id'];

// A floating control for the states the clicks of the screen cannot reach (the Steam down, the
// skeleton) and for the density. The others are reached on the screen itself: Instalar por ID
// (Fb2), Instalar on Autotsar Trailers (Fb3), Remover on that DAMN Library (Fb5), Mapa em uso (Fb6),
// a search with no match (Me2), the Instalados tab (Me4).
export default function ScenarioPicker() {
  const queryClient = useQueryClient();
  const repository = getModsRepository();
  const [scenario, setScenario] = useState<ScenarioId>('default');
  const [density, setDensity] = useState<Density>(
    document.documentElement.dataset.density === 'compact' ? 'compact' : 'comfortable',
  );

  if (!(repository instanceof MockModsRepository)) return null;

  function choose(id: ScenarioId) {
    if (!(repository instanceof MockModsRepository)) return;
    setScenario(id);
    repository.reset();
    if (id === 'steam-down') repository.setSteamDown(true);
    if (id === 'loading') repository.hold();
    void queryClient.resetQueries({ queryKey: modsKeys.all });
  }

  function chooseDensity(next: Density) {
    setDensity(next);
    document.documentElement.dataset.density = next;
  }

  const field = 'rounded-sm border border-border-strong bg-surface-1 px-2 py-1 text-xs text-text';

  return (
    <aside
      aria-label={HEADING}
      className="fixed bottom-3 left-3 z-40 flex w-[260px] flex-col gap-2 rounded-md border border-border-strong bg-surface-3 p-3 shadow-1"
    >
      <p className="font-mono text-[11px] text-text-muted">{HEADING}</p>
      <label className="flex flex-col gap-1 text-xs text-text-muted">
        Estado de Mods
        <select
          value={scenario}
          onChange={(event) => {
            const chosen = SCENARIOS.find(({ id }) => id === event.target.value);
            if (chosen) choose(chosen.id);
          }}
          className={field}
        >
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
