import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';

import { ScenarioPanel } from '@/shared/dev/ScenarioPanel';

import { logKeys } from '../keys';
import { MockLogRepository } from '../mock/repository';
import { getLogRepository } from '../repository';

const SCENARIOS = [
  { id: 'default', label: 'Ao vivo', design: 'G1' },
  { id: 'loading', label: 'Carregando (esqueleto)', design: 'sem prancha' },
] as const;

type ScenarioId = (typeof SCENARIOS)[number]['id'];

// Pausing, copying and the level filter are reached on the screen itself (G1); the skeleton is not.
export default function ScenarioPicker() {
  const queryClient = useQueryClient();
  const repository = getLogRepository();
  const [scenario, setScenario] = useState<ScenarioId>('default');

  if (!(repository instanceof MockLogRepository)) return null;

  function choose(id: string) {
    const chosen = SCENARIOS.find((candidate) => candidate.id === id);
    if (!chosen || !(repository instanceof MockLogRepository)) return;
    setScenario(chosen.id);
    repository.reset();
    if (chosen.id === 'loading') repository.hold();
    void queryClient.resetQueries({ queryKey: logKeys.all });
  }

  return (
    <ScenarioPanel label="Estado de Log" value={scenario} options={SCENARIOS} onChange={choose} />
  );
}
