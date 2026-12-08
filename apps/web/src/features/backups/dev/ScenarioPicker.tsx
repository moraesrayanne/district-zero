import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { ScenarioPanel } from '@/shared/dev/ScenarioPanel';

import { backupsKeys } from '../keys';
import type { BackupsScenario } from '../mock/data';
import { MockBackupsRepository } from '../mock/repository';
import { getBackupsRepository } from '../repository';

const SCENARIOS = [
  { id: 'failed', label: 'Com falha de hoje', design: 'B1' },
  { id: 'running', label: 'Em andamento', design: 'B2' },
  { id: 'empty', label: 'Vazio', design: 'B3' },
  { id: 'loading', label: 'Carregando (esqueleto)', design: 'sem prancha' },
] as const;

type ScenarioId = (typeof SCENARIOS)[number]['id'];

export default function ScenarioPicker() {
  const queryClient = useQueryClient();
  const repository = getBackupsRepository();
  const [scenario, setScenario] = useState<ScenarioId>('failed');

  if (!(repository instanceof MockBackupsRepository)) return null;

  function choose(id: string) {
    const chosen = SCENARIOS.find((candidate) => candidate.id === id);
    if (!chosen || !(repository instanceof MockBackupsRepository)) return;
    setScenario(chosen.id);
    repository.reset();
    if (chosen.id === 'loading') repository.hold();
    else repository.setScenario(chosen.id satisfies BackupsScenario);
    void queryClient.resetQueries({ queryKey: backupsKeys.all });
  }

  return (
    <ScenarioPanel
      label="Estado de Backups"
      value={scenario}
      options={SCENARIOS}
      onChange={choose}
    />
  );
}
