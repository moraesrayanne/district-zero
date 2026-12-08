import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { ScenarioPanel } from '@/shared/dev/ScenarioPanel';

import { activityKeys } from '../keys';
import { MockActivityRepository } from '../mock/repository';
import { getActivityRepository } from '../repository';

const SCENARIOS = [
  { id: 'default', label: 'Linha do tempo', design: 'A1' },
  { id: 'empty', label: 'Vazia', design: 'A2' },
  { id: 'loading', label: 'Carregando (esqueleto)', design: 'sem prancha' },
] as const;

type ScenarioId = (typeof SCENARIOS)[number]['id'];

// The filters are reached on the screen itself (A1); the empty state and the skeleton are not.
export default function ScenarioPicker() {
  const queryClient = useQueryClient();
  const repository = getActivityRepository();
  const [scenario, setScenario] = useState<ScenarioId>('default');

  if (!(repository instanceof MockActivityRepository)) return null;

  function choose(id: string) {
    const chosen = SCENARIOS.find((candidate) => candidate.id === id);
    if (!chosen || !(repository instanceof MockActivityRepository)) return;
    setScenario(chosen.id);
    repository.reset();
    if (chosen.id === 'empty') repository.setEmpty(true);
    if (chosen.id === 'loading') repository.hold();
    void queryClient.resetQueries({ queryKey: activityKeys.all });
  }

  return (
    <ScenarioPanel
      label="Estado de Atividade"
      value={scenario}
      options={SCENARIOS}
      onChange={choose}
    />
  );
}
